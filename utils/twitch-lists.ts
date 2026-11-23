import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { gqlSmartbox } from "./twitch-gql.ts";

// Chatter-, Follower- und Account-Abfragen ueber Helix, aus sb-v2s v2/utils/twitch-lists.ts.
// /chat/chatters braucht moderator:read:chatters (nur wo der Bot moddet, sonst 403);
// /channels/followers liefert die Gesamtzahl auch ohne Mod-Rechte.

const CHATTER_PAGE_SIZE = 1000; // Helix-Maximum
export const CHATTERS_CAP = 20_000;

type ChatterPage = {
	data: { user_id: string; user_login: string; }[];
	total?: number;
	pagination?: { cursor?: string; };
};

export type ChatterList = { total: number; names: string[]; users: { id: string; login: string; }[]; forbidden: boolean; };

/** Chatterliste eines Channels; forbidden = keine Rechte (nicht Mod / Scope fehlt) */
export const fetchChatters = async (broadcasterId: string, moderatorId: string): Promise<ChatterList> => {
	const names: string[] = [];
	const users: { id: string; login: string; }[] = [];
	let total = 0;
	let cursor: string | undefined;
	do {
		const response = await core.Got.get("Helix")<ChatterPage>({
			url: "chat/chatters",
			searchParams: {
				broadcaster_id: broadcasterId,
				moderator_id: moderatorId,
				first: CHATTER_PAGE_SIZE,
				...((cursor) ? { after: cursor } : {})
			}
		});

		if (response.statusCode === 403) {
			return { total: 0, names: [], users: [], forbidden: true };
		}
		else if (!response.ok) {
			throw new Error(`Helix chat/chatters: ${response.statusCode}`);
		}

		total = response.body.total ?? total;
		for (const row of response.body.data) {
			names.push(row.user_login);
			users.push({ id: row.user_id, login: row.user_login });
		}

		cursor = response.body.pagination?.cursor;
	} while (cursor && names.length < CHATTERS_CAP);

	return { total: total || names.length, names, users, forbidden: false };
};

/**
 * Nur die Follower-Gesamtzahl, eine Seite statt der vollen Liste (fuer new-account-followers-guard).
 * null bei Fehler - der Aufrufer soll das ignorieren, nicht als 0 werten.
 */
export const fetchFollowerCount = async (userId: string): Promise<number | null> => {
	const response = await core.Got.get("Helix")<{ total?: number; }>({
		url: "channels/followers",
		searchParams: { broadcaster_id: userId, first: 1 }
	});

	return (response.ok && typeof response.body.total === "number") ? response.body.total : null;
};

/** Alter eines Accounts in Tagen; null, wenn nicht ermittelbar */
export const accountAgeDays = async (identifier: string, options: { byId?: boolean; } = {}): Promise<{ id: string; ageDays: number; } | null> => {
	const user = await fetchTwitchUser(identifier, options).catch((e: unknown) => {
		console.warn(`[twitch-lists] Altersabfrage fehlgeschlagen fuer ${identifier}`, e);
		return null;
	});

	if (!user?.created_at) {
		return null;
	}

	return { id: user.id, ageDays: (Date.now() - Date.parse(user.created_at)) / 86_400_000 };
};

/** Thumbnail-URL des laufenden Streams (440x248) oder null, wenn nicht live */
export const fetchStreamThumbnailUrl = async (userId: string): Promise<string | null> => {
	const response = await core.Got.get("Helix")<{ data: { thumbnail_url: string; }[]; }>({
		url: "streams",
		searchParams: { user_id: userId }
	});

	const url = (response.ok) ? response.body.data[0]?.thumbnail_url : null;
	return (url) ? url.replace("{width}", "440").replace("{height}", "248") : null;
};

export type HelixUserEmote = { id: string; name: string; emote_type: string; emote_set_id: string; owner_id: string; format: string[]; };

/**
 * Alle Emotes, die ein Account nutzen kann (Supibots TwitchPlatform.fetchTwitchEmotes, Helix chat/emotes/user,
 * Scope user:read:emotes) - fuer botsubs
 */
export const fetchUserEmotes = async (userId: string): Promise<HelixUserEmote[]> => {
	const result: HelixUserEmote[] = [];
	let cursor: string | undefined;
	do {
		const response = await core.Got.get("Helix")<{ data: HelixUserEmote[]; pagination?: { cursor?: string; }; }>({
			url: "chat/emotes/user",
			searchParams: { user_id: userId, ...((cursor) ? { after: cursor } : {}) }
		});

		if (!response.ok) {
			throw new Error(`Helix chat/emotes/user: ${response.statusCode}`);
		}

		result.push(...response.body.data);
		cursor = response.body.pagination?.cursor;
	} while (cursor);

	return result;
};

export const FOLLOWERS_CAP = 10_000;
const FOLLOWER_PAGE_SIZE = 100;

/**
 * Follower eines Channels (neueste zuerst, aus sb-v2s fetchFollowers): Gesamtzahl gibt es immer, die Namen nur,
 * wo der Bot moddet - ohne Rechte bleibt names leer. null, wenn es den Account nicht gibt.
 */
export const fetchFollowers = async (login: string): Promise<{ total: number; names: string[]; } | null> => {
	const user = await fetchTwitchUser(login);
	if (!user) {
		return null;
	}

	const names: string[] = [];
	let total = 0;
	let cursor: string | undefined;
	do {
		const response = await core.Got.get("Helix")<{ data: { user_login: string; }[]; total?: number; pagination?: { cursor?: string; }; }>({
			url: "channels/followers",
			searchParams: { broadcaster_id: user.id, first: FOLLOWER_PAGE_SIZE, ...((cursor) ? { after: cursor } : {}) }
		});
		if (!response.ok) {
			throw new Error(`Helix channels/followers: ${response.statusCode}`);
		}

		total = response.body.total ?? total;
		names.push(...response.body.data.map(i => i.user_login));
		cursor = response.body.pagination?.cursor;
	} while (cursor && names.length < FOLLOWERS_CAP);

	return { total, names: names.slice(0, FOLLOWERS_CAP) };
};

type GqlChatters = { user: { channel: { chatters: { count: number | null; } & Record<"viewers" | "vips" | "moderators" | "broadcasters" | "staff", { login: string; }[]>; } | null; } | null; };

/** Chatterliste per SmartBox-GQL fuer Channels ohne Mod-Rechte (sb-v2s fetchChattersGql); null ohne Daten */
export const fetchChattersGql = async (channel: string): Promise<ChatterList | null> => {
	const data = await gqlSmartbox<GqlChatters>(`
		query {
			user(login: ${JSON.stringify(channel)}) {
				channel {
					chatters {
						count
						viewers { login }
						vips { login }
						moderators { login }
						broadcasters { login }
						staff { login }
					}
				}
			}
		}
	`).catch(() => null);

	const chatters = data?.user?.channel?.chatters;
	if (!chatters) {
		return null;
	}

	const names = [
		...chatters.viewers, ...chatters.vips, ...chatters.moderators, ...chatters.broadcasters, ...chatters.staff
	].map(i => i.login).slice(0, CHATTERS_CAP);

	return { total: chatters.count ?? names.length, names, users: [], forbidden: false };
};
