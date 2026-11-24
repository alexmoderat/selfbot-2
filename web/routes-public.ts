import { execFile, execSync } from "node:child_process";
import { query as utilityQuery } from "../utils/utility-db.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Router, type Request, type Response } from "express";

import * as phrases from "../singletons/moderation-phrases.ts";
import { getRecentActions } from "../singletons/moderation.ts";
import { getRecent } from "../singletons/event-feed.ts";
import { recentChat } from "../chat-modules/chat-console-log/index.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { fetchChannelRoleList, fetchUserRoleList } from "../utils/roles-tv.ts";
import { getValidToken, helixAsUser } from "../utils/user-tokens.ts";
import { buildEntries } from "../commands/botcommands/index.ts";
import { PUBLIC_RUN_COMMANDS, runPublicCommand } from "./command-runner.ts";
import { uploadToOwnHaste } from "../utils/haste.ts";
import { formatSupibotOnly, loadSupibotCommands, supibotOnly } from "../utils/supibot-only.ts";

/**
 * Oeffentliche Status-/Statistik-Endpunkte aus sb-v2s auth-server.ts fuer status.html, stats.html, stream-stats.html,
 * logs.html, roles.html und das botwatch-dashboard des autojoin-bots (/api/network-bot-stats, CORS offen).
 * Antwortformen (auch die deutschen Schluessel wie "selbst") unveraendert, damit die Seiten gleich bleiben.
 */
const execFileAsync = promisify(execFile);
const PROCESS_START = Date.now();
const ROOT = path.resolve(import.meta.dirname, "..");
const AUTOJOIN_STATS_FILE = "/root/twitch-autojoin-bot/stats.json";
const NETWORK_STATS_TTL = 5 * 60_000;
let supibotOnlyCache: { text: string; url: string; } | null = null;

// Kategorien des Network-Bot-Radars (sb-v2: CATEGORY_LABELS)
export const CATEGORY_LABELS: Record<string, string> = {
	fm: "Repeated First Message Bot",
	vb: "Repeated Viewbot Seller",
	dc: "Repeated Discord Scammer",
	sm: "Repeated Social Media Scammer"
};
// Ban-Gruende mit eindeutiger Scam-/Bot-Kategorie (sb-v2 ban-log-maria: SCAM_REASON_PATTERN)
export const SCAM_REASON_PATTERN = /viewbot|sellerbot|follow-?bot|malware|scam|phishing|ban.?evader/i;

const one = (value: unknown) => (Array.isArray(value)) ? String(value[0] ?? "") : (value === undefined || value === null) ? "" : String(value);
const count = async (sql: string) => Number((await core.Query.raw(sql) as { c: number | bigint; }[])[0]?.c ?? 0);

export const formatDbUptime = (total: number) => {
	const weeks = Math.floor(total / 604_800);
	const days = Math.floor((total % 604_800) / 86_400);
	const hours = Math.floor((total % 86_400) / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	if (weeks > 0) return `${weeks}w ${days}d ${hours}h ${minutes}m ${secs}s`;
	if (days > 0) return `${days}d ${hours}h ${minutes}m ${secs}s`;
	if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
	return `${minutes}m ${secs}s`;
};

/** Gesamtzahl der Bans laut Ban-Log, kurz gecacht (sb-v2: getTotalBans) */
let totalBans = { value: 0, at: 0 };
const getTotalBans = async () => {
	if (Date.now() - totalBans.at > 60_000) {
		totalBans = { value: await count("SELECT COUNT(*) AS c FROM selfbot2_data.Moderation_Ban_Log").catch(() => totalBans.value), at: Date.now() };
	}
	return totalBans.value;
};

export const getScammerStatus = async (username: string) => {
	const rows = await core.Query.getRecordset<{ Channel_Name: string; Reason: string; }[]>(rs => rs
		.select("Channel_Name", "Reason")
		.from("selfbot2_data", "Moderation_Ban_Log")
		.where("Username = %s", username.toLowerCase())
		.orderBy("Created DESC")
	);
	const scamRows = rows.filter(i => SCAM_REASON_PATTERN.test(i.Reason));
	if (scamRows.length === 0) {
		return { monitored: false, reason: null as string | null, banCount: 0, channels: [] as string[] };
	}
	return { monitored: true, reason: scamRows[0].Reason, banCount: scamRows.length, channels: [...new Set(scamRows.map(i => i.Channel_Name))] };
};

let networkCache: { data: unknown; at: number; } | null = null;
let networkRefreshing = false;
const computeNetworkStats = async () => {
	const categories: Record<string, { distinctUsers: number; sightings: number; }> = {};
	const bans: Record<string, { main: number; kletztenbrot: number; }> = {};
	for (const [cat, label] of Object.entries(CATEGORY_LABELS)) {
		const rows = await utilityQuery<{ users: number | string; sightings: number | string; }>("SELECT COUNT(DISTINCT user_id) AS users, COUNT(*) AS sightings FROM first_message_sightings WHERE normalized_text LIKE ?", [`${cat}::%`]);
		categories[cat] = { distinctUsers: Number(rows[0]?.users ?? 0), sightings: Number(rows[0]?.sightings ?? 0) };

		const like = `'%${core.Query.escapeString(label)}%'`;
		const main = await count(`SELECT COUNT(DISTINCT Username) AS c FROM selfbot2_data.Moderation_Ban_Log WHERE Reason LIKE ${like}`);
		// Kletztenbrots Bot-Schema (gleicher Server), fehlt das Recht oder das Schema, zaehlt es 0
		const kletztenbrot = await count(`SELECT COUNT(DISTINCT username) AS c FROM kletztenbrot_chat_data.ban_log WHERE reason LIKE ${like}`).catch(() => 0);
		bans[cat] = { main, kletztenbrot };
	}
	const monitoredUsers = Number((await utilityQuery<{ c: number | string; }>("SELECT COUNT(DISTINCT user_id) AS c FROM first_message_sightings"))[0]?.c ?? 0);
	return { categories, bans, categoryLabels: CATEGORY_LABELS, monitoredUsers };
};

const refreshNetworkStats = () => {
	if (networkRefreshing) {
		return;
	}
	networkRefreshing = true;
	computeNetworkStats()
		.then((data) => { networkCache = { data, at: Date.now() }; })
		.catch((e: unknown) => {
			networkCache ??= { data: { error: (e instanceof Error) ? e.message : String(e) }, at: Date.now() };
			console.warn("[web] network-bot-stats fehlgeschlagen", e);
		})
		.finally(() => { networkRefreshing = false; });
};

type Pm2Proc = { name: string; pm2_env?: { status?: string; pm_uptime?: number; restart_time?: number; }; monit?: { memory?: number; cpu?: number; }; };

/** Chatlog eines Channels aus selfbot2_chat_line (Platform_ID = Twitch-ID, Name ueber User_Alias) */
const chatLogs = async (channelName: string, options: { limit: number; offset?: number; search?: string | null; user?: string | null; }) => {
	const channel = sb.Channel.get(channelName, sb.Platform.getAsserted("twitch"));
	if (!channel || !await core.Query.isTablePresent("selfbot2_chat_line", channel.getDatabaseName())) {
		return [];
	}

	const where = [];
	if (options.search) {
		where.push(`Line.Text LIKE '%${core.Query.escapeString(options.search)}%'`);
	}
	if (options.user) {
		where.push(`User_Alias.Name = '${core.Query.escapeString(options.user.toLowerCase())}'`);
	}
	const rows = await core.Query.raw(`
		SELECT Line.ID AS id, COALESCE(User_Alias.Name, Line.Platform_ID) AS username, Line.Platform_ID AS user_id,
			Line.Text AS message, Line.Posted AS created_at
		FROM selfbot2_chat_line.\`${channel.getDatabaseName()}\` AS Line
		LEFT JOIN selfbot2_core.User_Alias ON User_Alias.Twitch_ID = Line.Platform_ID
		${(where.length > 0) ? `WHERE ${where.join(" AND ")}` : ""}
		ORDER BY Line.ID DESC
		LIMIT ${options.limit} OFFSET ${options.offset ?? 0}
	`) as { id: number; username: string; user_id: string; message: string; created_at: Date; }[];
	return rows;
};
export { chatLogs };

export const createPublicRouter = () => {
	const router = Router();
	const cors = (res: Response) => res.header("Access-Control-Allow-Origin", "*");
	const route = (handler: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
		handler(req, res).catch((e: unknown) => {
			console.warn("[web] Fehler", req.path, e);
			res.status(500).json({ error: (e instanceof Error) ? e.message : String(e) });
		});
	};

	router.get("/api/status", route(async (_req, res) => {
		cors(res);
		const pm2 = async () => {
			try {
				const { stdout } = await execFileAsync("pm2", ["jlist"], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 });
				return (JSON.parse(stdout) as Pm2Proc[]).map(i => ({
					name: i.name,
					status: i.pm2_env?.status,
					uptimeMs: (i.pm2_env?.status === "online") ? Date.now() - (i.pm2_env.pm_uptime ?? Date.now()) : null,
					restarts: i.pm2_env?.restart_time ?? 0,
					memoryMiB: (i.monit?.memory) ? Number((i.monit.memory / 1024 / 1024).toFixed(1)) : null,
					cpu: i.monit?.cpu ?? null
				}));
			}
			catch (e) {
				console.warn("[web] pm2 jlist fehlgeschlagen", e);
				return null;
			}
		};
		const dbLatency = async () => {
			const start = Date.now();
			try {
				await core.Query.raw("SELECT 1");
				return Date.now() - start;
			}
			catch {
				return null;
			}
		};
		const justlogChannels = async () => {
			const response = await core.Got.get("Global")<{ channels?: unknown[]; }>({ url: "http://127.0.0.1:8025/channels", timeout: { request: 3000 } }).catch(() => null);
			return (response?.ok) ? (response.body.channels?.length ?? null) : null;
		};
		const commit = () => {
			try {
				return execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
			}
			catch {
				return "unknown";
			}
		};
		// Ausgewaehlte Log-Zeilen dieses Prozesses (sb-v2: channel-notify, degraded, Ban-Ansagen, Startfehler, Cron-Fehler)
		const recentEvents = () => {
			const file = path.join(homedir(), ".pm2", "logs", `${process.env.name ?? "selfbot2"}-out.log`);
			if (!existsSync(file)) {
				return [];
			}
			const pattern = /\[channel-manager\]|\[suspension\]|\[degraded\]|has received a Twitch ban|Startfehler|Cron.*(Fehler|fehlgeschlagen)/;
			return readFileSync(file, "utf8").split("\n").filter(i => pattern.test(i)).slice(-30).reverse();
		};

		const twitch = sb.Platform.getAsserted("twitch");
		const [processes, dbMs, justlog] = await Promise.all([pm2(), dbLatency(), justlogChannels()]);
		res.json({
			timestamp: Date.now(),
			selbst: {
				uptimeMs: Date.now() - PROCESS_START,
				channels: sb.Channel.getJoinableForPlatform(twitch).length,
				memoryMiB: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
				commit: commit(),
				node: process.version
			},
			pm2: processes,
			dbLatenzMs: dbMs,
			justlogChannels: justlog,
			justlogSyncedAt: null,
			chatFeed: recentChat(),
			letzteEreignisse: recentEvents()
		});
	}));

	router.get("/api/stats/global", route(async (_req, res) => {
		const twitch = sb.Platform.getAsserted("twitch");
		const channels = sb.Channel.getJoinableForPlatform(twitch);
		const tokens = new Set((await core.Query.raw("SELECT Login FROM selfbot2_data.User_Token") as { Login: string; }[]).map(i => i.Login));
		let blacklisted = 0;
		for (const channel of sb.Channel.data.values()) {
			if (channel.Mode === "Inactive" && (await channel.getDataProperty("inactive"))?.reason === "manual") {
				blacklisted++;
			}
		}
		const uptime = (await core.Query.raw("SHOW GLOBAL STATUS LIKE 'Uptime'") as { Value: string; }[])[0]?.Value;

		res.json({
			channels: channels.length,
			botChannels: channels.filter(i => tokens.has(i.Name)).length,
			banPhrases: phrases.getGlobal().length + [...sb.Channel.data.values()].reduce((sum, i) => sum + phrases.getChannelPhrases(i.ID).length, 0),
			blacklist: blacklisted,
			banWatch: await count("SELECT COUNT(*) AS c FROM selfbot2_data.Notify_Ban"),
			streamersWatched: await count("SELECT COUNT(DISTINCT Streamer_ID) AS c FROM selfbot2_data.Notify_Live"),
			customCommands: await count("SELECT COUNT(*) AS c FROM selfbot2_data.Custom_Command"),
			notifications: await count("SELECT COUNT(*) AS c FROM selfbot2_data.Notify_Live"),
			trackedUsers: await count("SELECT COUNT(DISTINCT User_ID) AS c FROM selfbot2_data.Watchtime").catch(() => 0),
			streakDaysTotal: await count("SELECT COUNT(*) AS c FROM selfbot2_data.Stream_Streak_Day").catch(() => 0),
			dbUptime: (uptime) ? formatDbUptime(Number(uptime)) : "unknown",
			timestamp: Date.now()
		});
	}));

	router.get("/api/mod-actions", route(async (_req, res) => {
		cors(res);
		res.json({ actions: getRecentActions(), totalBans: await getTotalBans() });
	}));

	router.get("/api/events/raw", (_req, res) => {
		cors(res);
		res.json({ events: getRecent(200) });
	});

	router.get("/api/network-bot-stats", (_req, res) => {
		cors(res);
		let live: unknown = null;
		try {
			live = JSON.parse(readFileSync(AUTOJOIN_STATS_FILE, "utf8"));
		}
		catch { /* autojoin-bot noch nicht bereit */ }
		if (!networkCache || Date.now() - networkCache.at >= NETWORK_STATS_TTL) {
			refreshNetworkStats();
		}
		res.json({ live, db: networkCache?.data ?? null, dbAgeMs: (networkCache) ? Date.now() - networkCache.at : null, timestamp: Date.now() });
	});

	router.get("/api/commands/list", (_req, res) => {
		res.json([...sb.Command.data.values()].map(i => ({
			name: i.Name,
			aliases: i.Aliases,
			usage: i.Usage ?? null,
			description: i.Description ?? null,
			permission: i.permission,
			noPrefix: i.Flags.includes("no-prefix")
		})));
	});

	// Oeffentliche Command-Seite /commands (alexmoderat, 01.11.2026): dieselbe Liste wie botcommands, ohne Owner-Commands
	// Dashboard-Link "Commands only working with Supibot": Liste frisch berechnen, als Tabelle auf den eigenen Haste-Server,
	// gleicher Inhalt = gleicher Link (keine neue Paste pro Klick)
	router.get("/api/commands/supibot-only", route(async (_req, res) => {
		const own = [...sb.Command.data.values()].map(i => i.toListed());
		const text = formatSupibotOnly(supibotOnly(loadSupibotCommands(), own));
		if (!text) {
			res.status(503).type("text/plain").send("The Supibot command list isn't available right now.");
			return;
		}

		if (supibotOnlyCache?.text !== text) {
			supibotOnlyCache = { text, url: await uploadToOwnHaste(text, { hash: "cmds" }) };
		}

		res.redirect(302, supibotOnlyCache.url);
	}));

	router.get("/api/commands/public", (_req, res) => {
		res.json(buildEntries()
			.filter(i => i.command.permission !== "owner")
			.map(({ command, prefix }) => ({
				name: command.Name,
				prefix,
				aliases: command.Aliases,
				description: command.Description,
				usage: command.Usage,
				permission: command.permission,
				runnable: PUBLIC_RUN_COMMANDS.has(command.Name)
			})));
	});

	router.post("/api/commands/run", route(async (req, res) => {
		const body = (req.body ?? {}) as { channel?: unknown; input?: unknown; };
		const result = await runPublicCommand({ channel: body.channel, input: body.input, ip: req.ip ?? "unknown" });
		if ("retryAfter" in result && result.retryAfter) {
			res.setHeader("Retry-After", String(result.retryAfter));
		}

		return res.status(result.status).json(("replies" in result) ? { replies: result.replies } : { error: result.error });
	}));

	router.get("/api/scammer", route(async (req, res) => {
		const name = one(req.query.name).trim().toLowerCase();
		if (!name) {
			return res.status(400).json({ error: "name parameter is required" });
		}
		return res.json(await getScammerStatus(name));
	}));

	// Wie /api/scammer, zusaetzlich das Network-Bot-Radar: gleiche Erstnachricht in >= 2 Channels = verdaechtig
	router.get("/api/monitored", route(async (req, res) => {
		const name = one(req.query.name).trim().toLowerCase();
		if (!name) {
			return res.status(400).json({ error: "name parameter is required" });
		}
		const banStatus = await getScammerStatus(name);
		if (banStatus.monitored) {
			return res.json(banStatus);
		}

		const user = await fetchTwitchUser(name).catch(() => null);
		const empty = { monitored: false, reason: null, banCount: 0, channels: [] };
		if (!user) {
			return res.json(empty);
		}
		const texts = (await utilityQuery<{ normalized_text: string; }>("SELECT DISTINCT normalized_text FROM first_message_sightings WHERE user_id = ? LIMIT 200", [user.id])).map(i => i.normalized_text);

		let bestReason: string | null = null;
		let bestChannels: string[] = [];
		for (const text of texts) {
			const channels = (await utilityQuery<{ channel: string; }>("SELECT DISTINCT channel FROM first_message_sightings WHERE normalized_text = ?", [text])).map(i => i.channel);
			if (channels.length >= 2 && channels.length > bestChannels.length) {
				bestChannels = channels;
				bestReason = CATEGORY_LABELS[text.split("::")[0]] ?? "Suspicious repeated message";
			}
		}
		return res.json((bestReason) ? { monitored: true, reason: `${bestReason} (not yet banned)`, banCount: 0, channels: bestChannels } : empty);
	}));

	// Rollen live von roles.tv - ohne eigene Sammlung (alexmoderat: "rollen brauchen wir gar nicht speichern")
	router.get("/api/roles/user/:username", route(async (req, res) => {
		const login = String(req.params.username).toLowerCase();
		const [mods, vips] = await Promise.all([fetchUserRoleList(login, "moderators"), fetchUserRoleList(login, "vips")]);
		const map = (list: typeof mods) => (list?.entries ?? []).map(i => ({ channel: i.login, first_seen: i.grantedAt, last_seen: null }));
		const roles = { mod: map(mods), vip: map(vips) };
		res.json({ user: login, roles, total: roles.mod.length + roles.vip.length, is_bot: false });
	}));
	router.get("/api/roles/channel/:channel", route(async (req, res) => {
		const channel = String(req.params.channel).toLowerCase();
		const [mods, vips] = await Promise.all([fetchChannelRoleList(channel, "moderators"), fetchChannelRoleList(channel, "vips")]);
		const map = (list: typeof mods) => (list?.entries ?? []).map(i => ({ user: i.login, user_id: null, first_seen: i.grantedAt, last_seen: null, is_bot: false }));
		const roles = { mod: map(mods), vip: map(vips) };
		res.json({ channel, roles, total: roles.mod.length + roles.vip.length, last_crawled: new Date().toISOString() });
	}));
	// Gesamtzahlen gab es nur aus sb-v2s gecrawlter Rollen-Tabelle - ohne Sammlung null
	router.get("/api/roles/stats", (_req, res) => {
		res.json({ channels_total: null, channels_crawled: null, entries_total: null, mods_total: null, vips_total: null, bots_total: null });
	});

	router.get("/api/update-stream-key", route(async (_req, res) => {
		const streamer = sb.Platform.getAsserted("twitch").selfName;
		const file = process.env.WEB_STREAM_SH;
		const token = await getValidToken(streamer);
		const user = await fetchTwitchUser(streamer);
		if (!token || !user) {
			return res.status(400).json({ error: `No token for ${streamer}. Re-authenticate first.` });
		}
		if (!file || !existsSync(file)) {
			return res.status(400).json({ error: "WEB_STREAM_SH not configured" });
		}
		const response = await helixAsUser<{ data?: { stream_key: string; }[]; }>(token, { url: "streams/key", searchParams: { broadcaster_id: user.id } });
		const streamKey = (response.ok) ? response.body.data?.[0]?.stream_key : undefined;
		if (!streamKey) {
			return res.status(400).json({ error: "Could not fetch stream key. Missing channel:read:stream_key scope?" });
		}
		writeFileSync(file, readFileSync(file, "utf8").replace(/^STREAM_KEY=".+"/m, `STREAM_KEY="${streamKey}"`));
		return res.json({ ok: true, stream_key: `${streamKey.slice(0, 20)}...` });
	}));

	router.get("/api/logs/:channel", route(async (req, res) => {
		const channel = String(req.params.channel).toLowerCase();
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 100, 1000);
		const offset = Number.parseInt(one(req.query.offset), 10) || 0;
		const search = one(req.query.search).trim() || null;
		const logs = (await chatLogs(channel, { limit, offset, search })).reverse();
		res.json({ channel, logs, limit, offset, count: logs.length });
	}));
	router.get("/api/logs/:channel/user/:username", route(async (req, res) => {
		const channel = String(req.params.channel).toLowerCase();
		const username = String(req.params.username).toLowerCase();
		const limit = Math.min(Number.parseInt(one(req.query.limit), 10) || 100, 1000);
		const logs = (await chatLogs(channel, { limit, user: username })).reverse();
		res.json({ channel, username, logs, count: logs.length });
	}));

	return router;
};
