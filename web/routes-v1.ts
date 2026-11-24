import { timingSafeEqual } from "node:crypto";
import type { SupiDate } from "supi-core";
import { Router, type NextFunction, type Request, type Response } from "express";

import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { pubsub } from "../singletons/pubsub.ts";
import { getBanStatusBatch, getChatRestrictedReasons, getUserProfile, gqlPublic } from "../utils/twitch-gql.ts";
import { getKnownNames, getMonitoredStatus } from "../utils/catquery-api.ts";
import { splitKind, summarize, type SightingRow } from "../utils/sightings.ts";
import { findLiveChatters } from "../utils/live-chatters.ts";
import { fetchChatters } from "../utils/twitch-lists.ts";
import { getToken, getValidToken, helixAsUser } from "../utils/user-tokens.ts";
import { chatLogs } from "./routes-public.ts";

/**
 * Oeffentliche API /v1/* mit API-Keys (WEB_API_KEYS, Bearer), /v1/public/bots, POST /v1/bots (WEB_BOTLIST_UPLOAD_TOKEN)
 * und /public/twitch/user (20 Anfragen/min je IP), aus sb-v2s auth-server.ts - Antwortformen unveraendert.
 * tackling.cc-Endpunkte (founders, usernameavailable, userfollows-Rueckfall) wie in sb-v2, der Dienst antwortete am
 * 24.10.2026 mit 503.
 */
const one = (value: unknown) => (Array.isArray(value)) ? String(value[0] ?? "") : (value === undefined || value === null) ? "" : String(value);
const lower = (value: unknown) => one(value).toLowerCase().replace(/^[@#]/, "").trim();

export const isValidApiKey = (token: string | null, keys: readonly string[]) => {
	if (!token) {
		return false;
	}
	const given = Buffer.from(token);
	return keys.some((key) => {
		const expected = Buffer.from(key);
		return expected.length === given.length && timingSafeEqual(expected, given);
	});
};

export const bearerToken = (header: string | undefined) => {
	const match = /^Bearer\s+(.+)$/i.exec(header ?? "");
	return match ? match[1].trim() : null;
};

const apiKeys = () => (process.env.WEB_API_KEYS ?? "").split(",").map(i => i.trim()).filter(Boolean);

const requireApiKey = (req: Request, res: Response, next: NextFunction) => {
	if (!isValidApiKey(bearerToken(req.headers.authorization), apiKeys())) {
		res.setHeader("WWW-Authenticate", "Bearer");
		res.status(401).json({ error: "Unauthorized" });
		return;
	}
	next();
};

const tackling = async (path: string, params: Record<string, string>) => {
	const response = await core.Got.get("GenericAPI")({
		url: `https://api.tackling.cc${path}`,
		searchParams: params,
		timeout: { request: 8000 }
	});
	return response.body;
};

const helix = async <T>(url: string, searchParams: Record<string, string | number>) => {
	const response = await core.Got.get("Helix")<T>({ url, searchParams });
	if (!response.ok) {
		throw new Error(`Helix ${url}: ${response.statusCode}`);
	}
	return response.body;
};

const banStatus = async (login: string) => (await getBanStatusBatch([login])).get(login.toLowerCase()) ?? null;

const recentChatters = async (channelName: string, minutes: number) => {
	const channel = sb.Channel.get(channelName, sb.Platform.getAsserted("twitch"));
	if (!channel || !await core.Query.isTablePresent("selfbot2_chat_line", channel.getDatabaseName())) {
		return { chatters: [], messages: 0 };
	}
	const rows = await core.Query.raw(`
		SELECT COALESCE(User_Alias.Name, Line.Platform_ID) AS username, Line.Platform_ID AS userId, COUNT(*) AS count
		FROM selfbot2_chat_line.\`${channel.getDatabaseName()}\` AS Line
		LEFT JOIN selfbot2_core.User_Alias ON User_Alias.Twitch_ID = Line.Platform_ID
		WHERE Line.Posted > NOW() - INTERVAL ${Math.trunc(minutes)} MINUTE
		GROUP BY Line.Platform_ID
	`) as { username: string; userId: string; count: number | bigint; }[];
	const chatters = rows.map(i => ({ username: i.username, userId: i.userId, count: Number(i.count) }));
	return { chatters, messages: chatters.reduce((sum, i) => sum + i.count, 0) };
};

const userPair = async (user: string, channel: string) => {
	type Result = { __typename: string; id?: string; login?: string; displayName?: string; } | null;
	const data = await gqlPublic<{ u: Result; c: Result; }>(`{
		u: userResultByLogin(login: ${JSON.stringify(user)}) { __typename ... on User { id login displayName } }
		c: userResultByLogin(login: ${JSON.stringify(channel)}) { __typename ... on User { id login displayName } }
	}`);
	const pick = (value: Result) => (value?.__typename === "User" && value.id) ? { id: value.id, login: value.login ?? "", displayName: value.displayName ?? "" } : null;
	return { u: pick(data?.u ?? null), c: pick(data?.c ?? null) };
};

// followed_at braucht Mod-Rechte des Bots im Channel; null = nicht gefolgt ODER kein Mod
const helixFollowedAt = async (userId: string, broadcasterId: string) => {
	const response = await core.Got.get("Helix")<{ data: { followed_at: string; }[]; }>({
		url: "channels/followers",
		searchParams: { broadcaster_id: broadcasterId, user_id: userId, first: 1 }
	}).catch(() => null);
	return (response?.ok) ? (response.body.data[0]?.followed_at ?? null) : null;
};

// Sub-Status braucht den Token des Broadcasters (channel:read:subscriptions)
const helixSubInfo = async (userId: string, broadcasterId: string, broadcasterLogin: string) => {
	const token = await getValidToken(broadcasterLogin);
	if (!token) {
		return null;
	}
	const response = await helixAsUser<{ data: { tier: string; is_gift: boolean; gifter_name?: string; }[]; }>(token, {
		url: "subscriptions",
		searchParams: { broadcaster_id: broadcasterId, user_id: userId }
	}).catch(() => null);
	return (response?.ok) ? (response.body.data[0] ?? null) : null;
};

const PUBLIC_RATE_LIMIT = 20;
const PUBLIC_RATE_WINDOW = 60_000;
const publicRateLimits = new Map<string, { count: number; resetAt: number; }>();
setInterval(() => {
	const now = Date.now();
	for (const [ip, entry] of publicRateLimits) {
		if (entry.resetAt < now) {
			publicRateLimits.delete(ip);
		}
	}
}, 5 * 60_000).unref();

const publicRateLimit = (req: Request, res: Response, next: NextFunction) => {
	const ip = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.socket.remoteAddress || "unknown";
	const now = Date.now();
	const entry = publicRateLimits.get(ip);
	if (!entry || entry.resetAt < now) {
		publicRateLimits.set(ip, { count: 1, resetAt: now + PUBLIC_RATE_WINDOW });
		next();
		return;
	}
	if (entry.count >= PUBLIC_RATE_LIMIT) {
		const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
		res.set("Retry-After", String(retryAfter));
		res.status(429).json({ error: "Rate limit exceeded", retryAfterSeconds: retryAfter });
		return;
	}
	entry.count++;
	next();
};

export const createV1Router = () => {
	const router = Router();
	const route = (handler: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
		handler(req, res).catch((e: unknown) => {
			res.status(500).json({ error: (e instanceof Error) ? e.message : String(e) });
		});
	};
	const v1 = (path: string, handler: (req: Request, res: Response) => Promise<unknown>) => router.get(path, requireApiKey, route(handler));

	v1("/v1/sightings", async (req, res) => {
		const name = lower(req.query.name);
		if (!name) {
			return res.status(400).json({ error: "Missing: name" });
		}
		const user = await fetchTwitchUser(name);
		if (!user) {
			return res.status(404).json({ error: "User not found" });
		}
		const rows = await core.Query.getRecordset<SightingRow[]>(rs => rs
			.select("channel AS Channel_Name", "Seen_At", "Normalized_Text")
			.from("chat_data", "first_message_sightings")
			.where("User_ID = %s", user.id)
			.orderBy("Seen_At ASC")
			.limit(501)
		);
		const truncated = rows.length > 500;
		const list = rows.slice(0, 500);
		const summary = summarize(list, 10);
		return res.json({
			login: name, userId: user.id, cached: false, truncated,
			count: summary?.count ?? 0, channels: summary?.channels ?? 0,
			firstSeen: summary?.firstSeen ?? null, lastSeen: summary?.lastSeen ?? null,
			topTexts: summary?.topTexts ?? [],
			sightings: list.map((i) => {
				const { kind, text } = splitKind(i.Normalized_Text);
				return { channel: i.Channel_Name, seenAt: i.Seen_At, kind, text };
			})
		});
	});

	v1("/v1/live-chatters", async (req, res) => {
		const channel = lower(req.query.channel);
		if (!channel || !/^[a-z0-9_]{1,25}$/.test(channel)) {
			return res.status(400).json({ error: "Missing or invalid: channel" });
		}
		const minutes = Math.min(Math.max(Number(one(req.query.minutes)) || 60, 1), 1440);
		const result = await findLiveChatters({
			recentChatters,
			resolveIds: async (names) => {
				const out: Record<string, string> = {};
				for (const name of names) {
					const user = await fetchTwitchUser(name).catch(() => null);
					if (user) {
						out[name.toLowerCase()] = user.id;
					}
				}
				return out;
			},
			liveStreams: async (ids) => {
				const out = [];
				for (let i = 0; i < ids.length; i += 100) {
					const response = await core.Got.get("Helix")<{ data: { user_id: string; user_login: string; game_name?: string; viewer_count?: number; started_at?: string; title?: string; }[]; }>({
						url: "streams",
						searchParams: new URLSearchParams([...ids.slice(i, i + 100).map(id => ["user_id", id]), ["first", "100"]])
					});
					for (const s of (response.ok) ? response.body.data : []) {
						out.push({ userId: s.user_id, login: s.user_login, game: s.game_name ?? null, viewers: s.viewer_count ?? 0, startedAt: s.started_at ?? null, title: s.title ?? null });
					}
				}
				return out;
			},
			monitored: async login => await getMonitoredStatus(login)
		}, channel, { minutes, onlyUnmonitored: one(req.query.onlyUnmonitored) === "true" });
		return res.json(result);
	});

	v1("/v1/twitch/user", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const [user, ban] = await Promise.all([getUserProfile(login), banStatus(login).catch(() => null)]);
		if (!user && !ban) {
			return res.status(404).json({ error: "User not found" });
		}
		return res.json({
			login: user?.login || login,
			displayName: user?.displayName || login,
			id: user?.id || null,
			banned: (ban) ? ban.banned : (user?.banned ?? false),
			banReason: (ban?.banned) ? ban.banReason : (user?.banReason ?? null),
			createdAt: user?.createdAt || null,
			updatedAt: null,
			followers: user?.followers ?? null,
			bio: user?.bio || null,
			roles: user?.roles || null,
			chatColor: user?.chatColor || null,
			emotePrefix: null,
			lastBroadcast: user?.lastBroadcast || null,
			stream: user?.stream || null,
			chatSettings: null
		});
	});

	v1("/v1/twitch/banstatus", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const result = await banStatus(login).catch(() => null);
		if (!result) {
			return res.status(503).json({ error: "GQL unavailable" });
		}
		return res.json({ login, banned: result.banned, banReason: (result.banned) ? result.banReason : null, source: "twitch-gql" });
	});

	v1("/v1/twitch/stream", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		type Stream = { id: string; type: string; viewersCount: number; createdAt: string; title: string; game: { id: string; name: string; } | null; };
		const data = await gqlPublic<{ userResultByLogin: { __typename: string; id: string; login: string; displayName: string; stream: Stream | null; } | null; }>(`{
			userResultByLogin(login: ${JSON.stringify(login)}) {
				__typename
				... on User { id login displayName stream { id type viewersCount createdAt title game { id name } } }
			}
		}`);
		const result = data?.userResultByLogin;
		if (!result || result.__typename !== "User") {
			return res.json({ login, live: false });
		}
		const s = result.stream;
		if (!s) {
			return res.json({ login, live: false, id: result.id, displayName: result.displayName });
		}
		return res.json({
			login: result.login, displayName: result.displayName, id: result.id, live: true,
			streamId: s.id, type: s.type, title: s.title, viewer_count: s.viewersCount,
			game_id: s.game?.id || null, game_name: s.game?.name || null, started_at: s.createdAt
		});
	});

	v1("/v1/twitch/modvip", async (req, res) => {
		const channel = lower(req.query.channel);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		type Edge = { node: { id: string; login: string; displayName: string; }; grantedAt: string; };
		const fetchAll = async (field: "mods" | "vips"): Promise<Edge[]> => {
			const items: Edge[] = [];
			let cursor: string | null = null;
			do {
				const after: string = (cursor) ? `, after: ${JSON.stringify(cursor)}` : "";
				const data: { user?: Record<string, { edges: Edge[]; pageInfo: { hasNextPage: boolean; endCursor: string; }; } | null>; } | null = await gqlPublic(`{
					user(login: ${JSON.stringify(channel)}) {
						${field}(first: 100${after}) { edges { node { id login displayName } grantedAt } pageInfo { hasNextPage endCursor } }
					}
				}`);
				const conn = data?.user?.[field];
				if (!conn) {
					break;
				}
				items.push(...conn.edges);
				cursor = (conn.pageInfo.hasNextPage) ? conn.pageInfo.endCursor : null;
			} while (cursor);
			return items;
		};
		const [mods, vips] = await Promise.all([fetchAll("mods"), fetchAll("vips")]);
		const map = (list: Edge[]) => list.map(i => ({ id: i.node.id, login: i.node.login, displayName: i.node.displayName, grantedAt: i.grantedAt }));
		return res.json({ mods: map(mods), vips: map(vips) });
	});

	const subAndFollow = async (req: Request, res: Response, withMeta: boolean) => {
		const user = lower(req.query.user);
		const channel = lower(req.query.channel);
		if (!user || !channel) {
			return res.status(400).json({ error: "Missing: user, channel" });
		}
		const { u, c } = await userPair(user, channel);
		if (!u || !c) {
			return res.status(404).json({ error: "User oder Channel nicht gefunden" });
		}
		const [subInfo, followedAt] = await Promise.all([helixSubInfo(u.id, c.id, channel), helixFollowedAt(u.id, c.id)]);
		const subscription = (subInfo) ? { tier: subInfo.tier, isGift: subInfo.is_gift, gifterName: subInfo.gifter_name || null } : null;
		const base = { user: u, channel: c, followedAt };
		if (!withMeta) {
			return res.json({ ...base, subscription, cumulative: null, streak: null, source: "helix-direct" });
		}
		return res.json({
			...base,
			statusHidden: false,
			subscription,
			cumulative: null,
			streak: null,
			meta: { followAccessible: followedAt !== null, subAccessible: Boolean((await getToken(channel))?.Access_Token) },
			source: "helix-direct"
		});
	};
	v1("/v1/twitch/subage", async (req, res) => await subAndFollow(req, res, true));
	v1("/v1/twitch/subfollowage", async (req, res) => await subAndFollow(req, res, false));

	v1("/v1/twitch/logs", async (req, res) => {
		const channel = lower(req.query.channel);
		const user = lower(req.query.user) || null;
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 100, 500);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		const logs = await chatLogs(channel, { limit, user });
		return res.json({ channel, user, count: logs.length, logs });
	});

	v1("/v1/bot/modactions", async (req, res) => {
		const channel = lower(req.query.channel);
		const user = lower(req.query.user);
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 50, 200);
		type ActionRow = {
			id: number; username: string; user_id: string | null; channel: string; type: string; duration: number | null;
			reason: string; status: string; mod_name: string | null; automated: boolean; banned_at: SupiDate;
		};
		const rows = await core.Query.getRecordset<ActionRow[]>(rs => {
			rs.select("ID AS id", "Username AS username", "User_ID AS user_id", "Channel_Name AS channel", "Type AS type", "Duration AS duration",
				"Reason AS reason", "Status AS status", "Mod_Name AS mod_name", "Automated AS automated", "Created AS banned_at")
				.from("selfbot2_data", "Moderation_Ban_Log")
				.orderBy("Created DESC")
				.limit(limit);
			if (channel) {
				rs.where("Channel_Name = %s", channel);
			}
			if (user) {
				rs.where("Username = %s", user);
			}
			return rs;
		});
		return res.json({ count: rows.length, actions: rows });
	});

	v1("/v1/bot/banwatch", async (req, res) => {
		const channelName = lower(req.query.channel);
		const channel = (channelName) ? sb.Channel.get(channelName, sb.Platform.getAsserted("twitch")) : null;
		const rows = await core.Query.getRecordset<{ Channel: number; Login: string; Message: string | null; Notified: SupiDate | null; }[]>(rs => {
			rs.select("Channel", "Login", "Message", "Notified").from("selfbot2_data", "Notify_Ban");
			if (channelName) {
				rs.where("Channel = %n", channel?.ID ?? 0);
			}
			return rs;
		});
		const banwatch = rows.map(i => ({ channel: sb.Channel.get(i.Channel)?.Name ?? null, login: i.Login, message: i.Message, notified_at: i.Notified }));
		return res.json({ count: banwatch.length, banwatch });
	});

	v1("/v1/bot/channels", async (_req, res) => {
		const twitch = sb.Platform.getAsserted("twitch");
		const all = [...sb.Channel.data.values()].filter(i => i.Platform === twitch);
		const joined = all.filter(i => i.Mode !== "Inactive").map(i => i.Name).sort();
		const parted = all.filter(i => i.Mode === "Inactive").map(i => i.Name).sort();
		return res.json({ joined: joined.length, parted: parted.length, channels: joined, partedChannels: parted });
	});

	v1("/v1/bot/status", async (_req, res) => {
		const twitch = sb.Platform.getAsserted("twitch");
		const all = [...sb.Channel.data.values()].filter(i => i.Platform === twitch);
		const ps = pubsub.status();
		return res.json({
			uptime: Math.floor(process.uptime()),
			channels: { irc: null, eventsub: all.filter(i => i.Mode !== "Inactive").length, parted: all.filter(i => i.Mode === "Inactive").length },
			pubsub: { connections: ps.connections, topics: ps.topics },
			memory: Math.round(process.memoryUsage().rss / 1024 / 1024),
			node: process.version
		});
	});

	// sb-v2 fuehrte eine eigene Namenshistorie (username_history); hier ueber CatQuery wie !names
	v1("/v1/bot/userhistory", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const names = await getKnownNames(login).catch(() => []);
		if (names.length === 0) {
			return res.status(404).json({ error: "User not found in history" });
		}
		return res.json({
			userId: names[0].user_id,
			history: names.map(i => ({ username: i.name, first_seen: i.first_timestamp, last_seen: i.last_timestamp }))
		});
	});

	v1("/v1/twitch/chatters", async (req, res) => {
		const channel = lower(req.query.channel);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		const user = await fetchTwitchUser(channel);
		if (!user) {
			return res.status(404).json({ error: "Channel nicht gefunden" });
		}
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 1000, 1000);
		const result = await fetchChatters(user.id, sb.Platform.getAsserted("twitch").selfId);
		if (result.forbidden) {
			return res.status(500).json({ error: "Request failed with status code 403" });
		}
		return res.json({ count: result.total, chatters: result.names.slice(0, limit) });
	});

	v1("/v1/twitch/recentmessages", async (req, res) => {
		const channel = lower(req.query.channel);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 100, 500);
		const rows = await chatLogs(channel, { limit });
		return res.json({
			channel,
			messages: rows.map(i => ({ id: i.id, username: i.username, userId: i.user_id, message: i.message, timestamp: i.created_at }))
		});
	});

	v1("/v1/twitch/clip", async (req, res) => {
		const slug = one(req.query.slug);
		if (!slug) {
			return res.status(400).json({ error: "Missing: slug" });
		}
		type Clip = { id: string; title: string; broadcaster_id: string; broadcaster_name: string; creator_id: string; creator_name: string; game_id: string; view_count: number; duration: number; created_at: string; thumbnail_url: string; url: string; };
		const data = await helix<{ data: Clip[]; }>("clips", { id: slug });
		const c = data.data[0];
		if (!c) {
			return res.status(404).json({ error: "Clip nicht gefunden" });
		}
		return res.json({
			id: c.id, slug: c.id, title: c.title,
			broadcaster: { id: c.broadcaster_id, login: c.broadcaster_name.toLowerCase(), displayName: c.broadcaster_name },
			creator: { id: c.creator_id, login: c.creator_name },
			game: { id: c.game_id },
			viewCount: c.view_count, duration: c.duration, createdAt: c.created_at, thumbnailUrl: c.thumbnail_url, url: c.url
		});
	});

	v1("/v1/twitch/game", async (req, res) => {
		const name = one(req.query.name);
		const id = one(req.query.id);
		if (!name && !id) {
			return res.status(400).json({ error: "Missing: name oder id" });
		}
		const data = await helix<{ data: { id: string; name: string; box_art_url: string; }[]; }>("games", (id) ? { id } : { name });
		const g = data.data[0];
		if (!g) {
			return res.status(404).json({ error: "Spiel nicht gefunden" });
		}
		return res.json({ id: g.id, name: g.name, boxArtUrl: g.box_art_url });
	});

	v1("/v1/twitch/userbadges", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const data = await gqlPublic<{ user: { broadcastBadges: unknown[]; } | null; }>(`{
			user(login: ${JSON.stringify(login)}) { broadcastBadges { setID version title description imageURL(size: QUADRUPLE) clickURL clickAction } }
		}`);
		return res.json({ login, badges: data?.user?.broadcastBadges ?? [] });
	});

	v1("/v1/twitch/pinnedmessage", async (req, res) => {
		const channel = lower(req.query.channel);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		const data = await gqlPublic<{ user: { channel: { pinnedChatMessages: { edges: { node: unknown; }[]; } | null; } | null; } | null; }>(`{
			user(login: ${JSON.stringify(channel)}) { channel { pinnedChatMessages(first: 1) { edges { node { id type updatedAt } } } } }
		}`);
		return res.json({ channel, pinnedMessage: data?.user?.channel?.pinnedChatMessages?.edges[0]?.node ?? null });
	});

	v1("/v1/twitch/founders", async (req, res) => {
		const channel = one(req.query.channel);
		if (!channel) {
			return res.status(400).json({ error: "Missing: channel" });
		}
		return res.json(await tackling("/twitch/Founders", { login: channel }));
	});

	v1("/v1/twitch/userfollowers", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const n = Math.min(Number.parseInt(one(req.query.limit), 10) || 20, 100);
		type Edge = { followedAt: string; node: { login: string; displayName: string; } | null; };
		const data = await gqlPublic<{ user: { followers: { totalCount: number; edges: Edge[]; } | null; } | null; }>(`{
			user(login: ${JSON.stringify(login)}) { followers(first: ${n}) { totalCount edges { followedAt node { login displayName } } } }
		}`);
		const f = data?.user?.followers;
		if (!f) {
			return res.status(404).json({ error: "User nicht gefunden" });
		}
		return res.json({
			login,
			totalCount: f.totalCount,
			followers: f.edges.filter(i => i.node).map(i => ({ login: i.node?.login, displayName: i.node?.displayName, followedAt: i.followedAt }))
		});
	});

	// Mit Nutzer-Token (oder als Bot-Konto) ueber Helix, sonst tackling.cc
	v1("/v1/twitch/userfollows", async (req, res) => {
		const login = lower(req.query.login);
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 100, 500);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const user = await fetchTwitchUser(login).catch(() => null);
		if (user) {
			const isBot = (login === sb.Platform.getAsserted("twitch").selfName);
			const token = (isBot) ? null : await getValidToken(login).catch(() => null);
			if (isBot || token) {
				type Page = { total: number; data: { broadcaster_id: string; broadcaster_login: string; broadcaster_name: string; followed_at: string; }[]; pagination?: { cursor?: string; }; };
				const follows = [];
				let total = 0;
				let cursor: string | undefined;
				do {
					const searchParams = { user_id: user.id, first: 100, ...((cursor) ? { after: cursor } : {}) };
					const response = (token)
						? await helixAsUser<Page>(token, { url: "channels/followed", searchParams })
						: await core.Got.get("Helix")<Page>({ url: "channels/followed", searchParams });
					if (!response.ok) {
						break;
					}
					total = response.body.total;
					for (const f of response.body.data) {
						if (follows.length >= limit) {
							break;
						}
						follows.push({ id: f.broadcaster_id, login: f.broadcaster_login, displayName: f.broadcaster_name, followedAt: f.followed_at });
					}
					cursor = (follows.length < limit) ? response.body.pagination?.cursor : undefined;
				} while (cursor);
				return res.json({ login: user.login, displayName: user.display_name, id: user.id, totalCount: total, follows, source: "helix-direct" });
			}
		}
		const data = await tackling("/twitch/UserFollows", { login }) as Record<string, unknown>;
		return res.json({ ...data, source: "tackling-fallback" });
	});

	v1("/v1/twitch/team", async (req, res) => {
		const team = lower(req.query.team);
		if (!team) {
			return res.status(400).json({ error: "Missing: team" });
		}
		type Member = { node: { login: string; displayName: string; profileImageURL: string; } | null; };
		const data = await gqlPublic<{ team: { id: string; name: string; displayName: string; description: string; members: { edges: Member[]; }; } | null; }>(`{
			team(name: ${JSON.stringify(team)}) {
				id name displayName description
				members(first: 100) { edges { node { login displayName profileImageURL(width: 70) } } }
			}
		}`);
		const t = data?.team;
		if (!t) {
			return res.status(404).json({ error: "Team nicht gefunden" });
		}
		return res.json({
			id: t.id, name: t.name, displayName: t.displayName, description: t.description,
			members: t.members.edges.filter(i => i.node).map(i => ({ login: i.node?.login, displayName: i.node?.displayName, logo: i.node?.profileImageURL }))
		});
	});

	v1("/v1/twitch/usernameavailable", async (req, res) => {
		const username = one(req.query.username);
		if (!username) {
			return res.status(400).json({ error: "Missing: username" });
		}
		return res.json(await tackling("/twitch/UsernameAvailable", { username }));
	});

	v1("/v1/twitch/topstreams", async (req, res) => {
		const n = Math.min(Number.parseInt(one(req.query.limit), 10) || 20, 100);
		type Node = { id: string; title: string; type: string; viewersCount: number; createdAt: string; game: { id: string; name: string; } | null; broadcaster: { login: string; displayName: string; profileImageURL: string; } | null; };
		const data = await gqlPublic<{ streams: { edges: { node: Node; }[]; } | null; }>(`{
			streams(first: ${n}) {
				edges { node { id title type viewersCount createdAt game { id name } broadcaster { login displayName profileImageURL(width: 70) } } }
			}
		}`);
		return res.json((data?.streams?.edges ?? []).map(({ node }) => ({
			id: node.id, title: node.title, type: node.type, viewers: node.viewersCount, startedAt: node.createdAt,
			game: (node.game) ? { id: node.game.id, name: node.game.name } : null,
			broadcaster: { login: node.broadcaster?.login, displayName: node.broadcaster?.displayName, logo: node.broadcaster?.profileImageURL }
		})));
	});

	v1("/v1/7tv/user", async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const user = await fetchTwitchUser(login);
		if (!user) {
			return res.status(404).json({ error: "Twitch-User nicht gefunden" });
		}
		const response = await core.Got.get("Global")({ url: `https://7tv.io/v3/users/twitch/${user.id}`, responseType: "json", timeout: { request: 8000 } });
		if (response.statusCode === 404) {
			return res.status(404).json({ error: "7TV-User nicht gefunden" });
		}
		return res.json(response.body);
	});

	router.delete("/v1/twitch/blockedterm", requireApiKey, route(async (req, res) => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const channel = lower(one(req.query.channel) || body.channel);
		const termId = one(req.query.id) || one(body.id);
		if (!channel || !termId) {
			return res.status(400).json({ error: "Missing: channel, id" });
		}
		const user = await fetchTwitchUser(channel);
		if (!user) {
			return res.status(404).json({ error: "Channel nicht gefunden" });
		}
		const twitch = sb.Platform.getAsserted("twitch");
		const response = await core.Got.get("Helix")({
			method: "DELETE",
			url: "moderation/blocked_terms",
			searchParams: { broadcaster_id: user.id, moderator_id: twitch.selfId, id: termId },
			responseType: "text"
		});
		if (response.statusCode === 401) return res.status(401).json({ error: "Bot-Token ungültig" });
		if (response.statusCode === 403) return res.status(403).json({ error: "Bot ist kein Mod in diesem Channel" });
		if (response.statusCode === 404) return res.status(404).json({ error: "Term nicht gefunden" });
		if (!response.ok) return res.status(500).json({ error: `Request failed with status code ${response.statusCode}` });
		return res.json({ success: true, channel, id: termId });
	}));

	/* ---------- oeffentliche Bot-Liste (chat_data.known_bots, gepflegt vom autojoin-bot) ---------- */

	router.get("/v1/public/bots", route(async (req, res) => {
		const limit = Math.min(Number.parseInt(one(req.query.limit) || "1000", 10), 10_000);
		const offset = Number.parseInt(one(req.query.offset) || "0", 10) || 0;
		const bots = await core.Query.raw(`SELECT user_id, login, source, added_at FROM chat_data.known_bots ORDER BY added_at DESC LIMIT ${limit} OFFSET ${offset}`);
		const total = (await core.Query.raw("SELECT COUNT(*) AS c FROM chat_data.known_bots") as { c: number; }[])[0]?.c ?? 0;
		return res.json({ total: Number(total), limit, offset, bots });
	}));
	router.get("/v1/public/bots/stats", route(async (_req, res) => {
		const rows = await core.Query.raw(`
			SELECT COUNT(*) AS total, SUM(CASE WHEN source LIKE '%viewbot%' THEN 1 ELSE 0 END) AS viewbots,
				SUM(CASE WHEN source LIKE '%followbot%' THEN 1 ELSE 0 END) AS followbots FROM chat_data.known_bots
		`) as { total: number; viewbots: number; followbots: number; }[];
		return res.json({ total: Number(rows[0]?.total ?? 0), viewbots: Number(rows[0]?.viewbots ?? 0), followbots: Number(rows[0]?.followbots ?? 0) });
	}));
	router.get("/v1/public/bots/:login", route(async (req, res) => {
		const login = String(req.params.login).toLowerCase().trim();
		const rows = await core.Query.raw(`SELECT user_id, login, source, added_at FROM chat_data.known_bots WHERE login = '${core.Query.escapeString(login)}' OR user_id = '${core.Query.escapeString(login)}'`) as Record<string, unknown>[];
		if (rows.length === 0) {
			return res.status(404).json({ known_bot: false });
		}
		return res.json({ known_bot: true, ...rows[0] });
	}));
	router.post("/v1/bots", (req, res, next) => {
		const token = one(req.query.token) || (req.headers.authorization ?? "").replace("Bearer ", "").trim();
		const expected = process.env.WEB_BOTLIST_UPLOAD_TOKEN;
		if (!token || !expected || token !== expected) {
			res.status(401).json({ error: "Unauthorized" });
			return;
		}
		next();
	}, route(async (req, res) => {
		const bots = (Array.isArray(req.body) ? req.body : [req.body]) as { login?: string; user_id?: string | number; source?: string; }[];
		let added = 0;
		for (const bot of bots) {
			if (!bot.login) {
				continue;
			}
			const userId = (bot.user_id) ? `'${core.Query.escapeString(String(bot.user_id))}'` : "NULL";
			const source = (bot.source) ? `'${core.Query.escapeString(bot.source)}'` : "NULL";
			await core.Query.raw(`
				INSERT INTO chat_data.known_bots (login, user_id, source) VALUES ('${core.Query.escapeString(bot.login.toLowerCase())}', ${userId}, ${source})
				ON DUPLICATE KEY UPDATE user_id = COALESCE(VALUES(user_id), user_id), source = COALESCE(VALUES(source), source)
			`);
			added++;
		}
		return res.json({ success: true, added });
	}));

	router.get("/public/twitch/user", publicRateLimit, route(async (req, res) => {
		const login = lower(req.query.login);
		if (!login) {
			return res.status(400).json({ error: "Missing: login" });
		}
		const [user, reasons] = await Promise.all([getUserProfile(login), getChatRestrictedReasons(login)]);
		if (!user || (user.banned && user.banReason === "UNKNOWN" && !user.id)) {
			return res.status(404).json({ error: "User not found" });
		}
		if (user.banned) {
			return res.json({ login: user.login, displayName: user.displayName, id: user.id, banned: true, banReason: user.banReason, createdAt: user.createdAt, updatedAt: null });
		}
		return res.json({
			login: user.login, displayName: user.displayName, id: user.id, banned: false, banReason: null,
			chatDisabled: reasons?.includes("CHANNEL_HAS_CONSEQUENCE") ?? false,
			createdAt: user.createdAt, updatedAt: null, followers: user.followers, bio: user.bio, chatColor: user.chatColor,
			roles: user.roles, lastBroadcast: user.lastBroadcast, stream: user.stream, chatSettings: null
		});
	}));

	return router;
};
