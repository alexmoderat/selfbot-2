import { SupiDate } from "supi-core";
import type { Channel } from "../classes/channel.ts";
import * as botList from "./twitchinsights-bots.ts";

// Datenschicht fuer Block 5 (Tracking), aus sb-v2s watchtime-maria, peak-viewers-maria, raids-maria,
// watch-streak-maria, admin-settings-maria (stream_state) und longest-sub-maria.

const escape = (value: string) => `'${core.Query.escapeString(value)}'`;

/* ---------- Bots (aus Ranglisten und Watchtime raus) ---------- */

const KNOWN_BOTS_TTL = 10 * 60 * 1000;
let knownBots: { at: number; set: Set<string>; } | null = null;

/**
 * chat_data.known_bots pflegt der autojoin-bot (eigenes Repo), sb-v2 und der selfbot lesen nur mit (SELECT-Recht),
 * dazu die TwitchInsights-Liste
 */
export const isKnownBot = async (login: string) => {
	if (!knownBots || Date.now() - knownBots.at > KNOWN_BOTS_TTL) {
		const rows = await core.Query.getRecordset<string[]>(rs => rs.select("login").from("chat_data", "known_bots").flat("login")).catch(() => null);
		knownBots = { at: Date.now(), set: new Set((rows ?? [...(knownBots?.set ?? [])]).map(i => String(i).toLowerCase())) };
	}

	const name = login.toLowerCase();
	return knownBots.set.has(name) || botList.isListedBot(name);
};

/* ---------- Watchtime ---------- */

export type WatchtimeRow = { Username: string; Minutes: number; Offline_Minutes: number; };

/** live = Minuten zaehlen als Watchtime, sonst als Offline-Chat-Zeit (ninou2, 17.09.2026: "2 differents stats") */
export const addWatchtime = async (channel: Channel, users: readonly { id: string; login: string; }[], minutes: number, live: boolean) => {
	if (users.length === 0) {
		return;
	}

	const column = (live) ? "Minutes" : "Offline_Minutes";
	const values = users.map(i => `(${channel.ID}, ${escape(i.id)}, ${escape(i.login)}, ${(live) ? minutes : 0}, ${(live) ? 0 : minutes}, NOW(3))`);
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Watchtime (Channel, User_ID, Username, Minutes, Offline_Minutes, Last_Seen)
		VALUES ${values.join(", ")}
		ON DUPLICATE KEY UPDATE ${column} = ${column} + ${Number(minutes)}, Username = VALUES(Username), Last_Seen = NOW(3)
	`);
};

export const getWatchtime = async (channel: Channel, usernameOrId: string) => await core.Query.getRecordset<WatchtimeRow | undefined>(rs => rs
	.select("Username", "Minutes", "Offline_Minutes")
	.from("selfbot2_data", "Watchtime")
	.where("Channel = %n", channel.ID)
	.where("(Username = %s OR User_ID = %s)", usernameOrId, usernameOrId)
	.limit(1)
	.single()
);

export const getTopWatchtime = async (channel: Channel, offline: boolean, limit: number) => await core.Query.getRecordset<WatchtimeRow[]>(rs => rs
	.select("Username", "Minutes", "Offline_Minutes")
	.from("selfbot2_data", "Watchtime")
	.where("Channel = %n", channel.ID)
	.where(`${(offline) ? "Offline_Minutes" : "Minutes"} > 0`)
	.orderBy(`${(offline) ? "Offline_Minutes" : "Minutes"} DESC`)
	.limit(limit)
);

/** Meiste Nachrichten im Channel - aus Message_Meta_User_Alias statt GROUP BY ueber das Log */
export const getTopChatters = async (channel: Channel, limit: number) => await core.Query.getRecordset<{ Name: string; Count: number; }[]>(rs => rs
	.select("User_Alias.Name AS Name", "Message_Count AS Count")
	.from("selfbot2_data", "Message_Meta_User_Alias")
	.join({ toDatabase: "selfbot2_core", toTable: "User_Alias", on: "Message_Meta_User_Alias.User_Alias = User_Alias.ID" })
	.where("Channel = %n", channel.ID)
	.orderBy("Message_Count DESC")
	.limit(limit)
);

/* ---------- Peak / Raids ---------- */

export const recordPeakIfHigher = async (broadcasterId: string, channelName: string, year: number, viewers: number) => {
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Peak_Viewers (User_ID, Year, Channel_Name, Viewers, Seen_At)
		VALUES (${escape(broadcasterId)}, ${Number(year)}, ${escape(channelName)}, ${Number(viewers)}, NOW(3))
		ON DUPLICATE KEY UPDATE
			Channel_Name = VALUES(Channel_Name),
			Seen_At = IF(VALUES(Viewers) > Viewers, VALUES(Seen_At), Seen_At),
			Viewers = GREATEST(Viewers, VALUES(Viewers))
	`);
};

export const getAllTimePeak = async (broadcasterId: string) => await core.Query.getRecordset<{ Channel_Name: string; Viewers: number; Seen_At: SupiDate; } | undefined>(rs => rs
	.select("Channel_Name", "Viewers", "Seen_At")
	.from("selfbot2_data", "Peak_Viewers")
	.where("User_ID = %s", broadcasterId)
	.orderBy("Viewers DESC")
	.limit(1)
	.single()
);

export const recordRaid = async (channel: Channel, raiderLogin: string, raiderDisplay: string, viewerCount: number) => {
	const row = await core.Query.getRow("selfbot2_data", "Raid_Received");
	row.setValues({
		Channel_ID: channel.Specific_ID ?? "",
		Channel_Name: channel.Name,
		Raider_Login: raiderLogin,
		Raider_Display: raiderDisplay,
		Viewer_Count: Math.max(0, Math.trunc(viewerCount) || 0)
	});
	await row.save({ skipLoad: true });
};

export const getRaidSummary = async (broadcasterId: string) => {
	const [biggest, count] = await Promise.all([
		core.Query.getRecordset<{ Raider_Login: string; Viewer_Count: number; Seen_At: SupiDate; } | undefined>(rs => rs
			.select("Raider_Login", "Viewer_Count", "Seen_At")
			.from("selfbot2_data", "Raid_Received")
			.where("Channel_ID = %s", broadcasterId)
			.orderBy("Viewer_Count DESC", "Seen_At ASC")
			.limit(1)
			.single()
		),
		core.Query.getRecordset<number | undefined>(rs => rs
			.select("COUNT(*) AS Count")
			.from("selfbot2_data", "Raid_Received")
			.where("Channel_ID = %s", broadcasterId)
			.single()
			.flat("Count")
		)
	]);

	return (biggest) ? { ...biggest, count: Number(count ?? 0) } : null;
};

/* ---------- Watch-Streaks ---------- */

export type WatchStreakRow = { Login: string; Channel_Name: string; Value: number; Seen_At: SupiDate; First_Value?: number | null; First_Seen_At?: SupiDate | null; Best_Value: number | null; Best_Seen_At: SupiDate | null; };

/**
 * First_* ist die erste Teilung des laufenden Streaks fuer !viewerstreakstart (ninou2, 03.11.2026). Faellt der Wert, hat ein
 * neuer Streak begonnen. Eintraege von vor dem Feld bleiben bis dahin NULL: sonst stuende dort "erste Teilung 175, heute".
 * Reihenfolge wichtig: MariaDB rechnet von links, First_* muss das alte Value sehen.
 */
export const buildWatchStreakUpsert = (entry: { channelId: string; channel: string; userId: string; login: string; value: number; }) => {
	const value = Math.trunc(entry.value);
	return `
		INSERT INTO selfbot2_data.Watch_Streak (Channel_ID, User_ID, Channel_Name, Login, Value, Seen_At, Best_Value, Best_Seen_At, First_Value, First_Seen_At)
		VALUES (${escape(entry.channelId)}, ${escape(entry.userId)}, ${escape(entry.channel.toLowerCase())}, ${escape(entry.login.toLowerCase())}, ${value}, NOW(3), ${value}, NOW(3), ${value}, NOW(3))
		ON DUPLICATE KEY UPDATE
			First_Seen_At = IF(VALUES(Value) < Value, VALUES(Seen_At), First_Seen_At),
			First_Value = IF(VALUES(Value) < Value, VALUES(Value), First_Value),
			Channel_Name = VALUES(Channel_Name), Login = VALUES(Login), Value = VALUES(Value), Seen_At = VALUES(Seen_At),
			Best_Seen_At = IF(Best_Value IS NULL OR VALUES(Value) > Best_Value, VALUES(Seen_At), Best_Seen_At),
			Best_Value = IF(Best_Value IS NULL OR VALUES(Value) > Best_Value, VALUES(Value), Best_Value)
	`;
};

export const recordWatchStreak = async (entry: Parameters<typeof buildWatchStreakUpsert>[0]) => {
	await core.Query.raw(buildWatchStreakUpsert(entry));
};

export const getWatchStreak = async (channelId: string, userId: string) => await core.Query.getRecordset<WatchStreakRow | undefined>(rs => rs
	.select("Login", "Channel_Name", "Value", "Seen_At", "Best_Value", "Best_Seen_At", "First_Value", "First_Seen_At")
	.from("selfbot2_data", "Watch_Streak")
	.where("Channel_ID = %s", channelId)
	.where("User_ID = %s", userId)
	.limit(1)
	.single()
);

export const getBestWatchStreak = async (userId: string) => await core.Query.getRecordset<WatchStreakRow | undefined>(rs => rs
	.select("Login", "Channel_Name", "Value", "Seen_At", "Best_Value", "Best_Seen_At")
	.from("selfbot2_data", "Watch_Streak")
	.where("User_ID = %s", userId)
	.where("Best_Value IS NOT NULL")
	.orderBy("Best_Value DESC", "Best_Seen_At ASC")
	.limit(1)
	.single()
);

/** channelId null = ueber alle Channels */
export const getTopWatchStreaks = async (channelId: string | null, limit: number) => await core.Query.getRecordset<WatchStreakRow[]>(rs => {
	rs.select("Login", "Channel_Name", "Value", "Seen_At", "Best_Value", "Best_Seen_At")
		.from("selfbot2_data", "Watch_Streak")
		.where("Best_Value IS NOT NULL")
		.orderBy("Best_Value DESC", "Best_Seen_At ASC")
		.limit(Math.max(1, Math.min(500, Math.trunc(limit))));

	if (channelId) {
		rs.where("Channel_ID = %s", channelId);
	}

	return rs;
});

/* ---------- Laengster Sub (chat_data.longest_sub, vom autojoin-bot gefuellt, nur lesen) ---------- */

export type LongestSubRow = { user_id: string; username: string; channel: string; max_months: number; };

export const getLongestSub = async (userId: string) => await core.Query.getRecordset<LongestSubRow | undefined>(rs => rs
	.select("user_id", "username", "channel", "max_months")
	.from("chat_data", "longest_sub")
	.where("user_id = %s", userId)
	.single()
);

export const getLongestSubRange = async (fromRank: number, toRank: number) => await core.Query.getRecordset<LongestSubRow[]>(rs => rs
	.select("user_id", "username", "channel", "max_months")
	.from("chat_data", "longest_sub")
	.orderBy("max_months DESC")
	.limit(Math.max(0, toRank - fromRank + 1))
	.offset(Math.max(0, fromRank - 1))
);

/* ---------- Stream-Zustand (Start, Spiel, Kategoriewechsel) ---------- */

export const setStreamState = async (channel: Channel, game: string | null) => {
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Stream_State (Channel, Started, Game) VALUES (${channel.ID}, NOW(3), ${(game) ? escape(game) : "NULL"})
		ON DUPLICATE KEY UPDATE Started = NOW(3), Game = VALUES(Game)
	`);
	await core.Query.raw(`DELETE FROM selfbot2_data.Stream_Game_Change WHERE Channel = ${channel.ID}`);
};

export const clearStreamState = async (channel: Channel) => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Stream_State WHERE Channel = ${channel.ID}`);
};

export const getStreamState = async (channel: Channel) => await core.Query.getRecordset<{ Started: SupiDate; Game: string | null; } | undefined>(rs => rs
	.select("Started", "Game")
	.from("selfbot2_data", "Stream_State")
	.where("Channel = %n", channel.ID)
	.single()
);

export const addStreamGameChange = async (channel: Channel, game: string | null) => {
	const row = await core.Query.getRow("selfbot2_data", "Stream_Game_Change");
	row.setValues({ Channel: channel.ID, Game: game });
	await row.save({ skipLoad: true });
};

/** Aktuelle Kategorie: letzter Wechsel waehrend des Streams, sonst das Startspiel */
export const getCurrentCategory = async (channel: Channel) => {
	const last = await core.Query.getRecordset<string | null | undefined>(rs => rs
		.select("Game")
		.from("selfbot2_data", "Stream_Game_Change")
		.where("Channel = %n", channel.ID)
		.orderBy("Changed DESC")
		.limit(1)
		.single()
		.flat("Game")
	);

	return last ?? (await getStreamState(channel))?.Game ?? null;
};

/* ---------- Bot-Rekorde ---------- */

export type RecordChannels = (string | { login: string; viewers: number; })[];

const parseChannels = (raw: string | null | undefined): RecordChannels | null => {
	if (!raw) {
		return null;
	}

	try {
		const value: unknown = JSON.parse(raw);
		return (Array.isArray(value)) ? value as RecordChannels : null;
	}
	catch {
		return null;
	}
};

/** { Value, Achieved, Channels } oder null; Channels nur, wenn beim Rekord mitgespeichert */
export const getRecord = async (name: string) => {
	const row = await core.Query.getRecordset<{ Value: number; Achieved: SupiDate; Channels: string | null; } | undefined>(rs => rs
		.select("Value", "Achieved", "Channels")
		.from("selfbot2_data", "Bot_Record")
		.where("Name = %s", name)
		.single()
	);

	return (row) ? { Value: row.Value, Achieved: row.Achieved, Channels: parseChannels(row.Channels) } : undefined;
};

/** true, wenn es ein neuer Rekord ist; channels (Logins oder {login, viewers}) werden mit dem Rekord gespeichert */
export const updateRecordIfHigher = async (name: string, value: number, channels: RecordChannels | null = null) => {
	const current = await getRecord(name);
	if (current && current.Value >= value) {
		return false;
	}

	const channelsSql = (channels) ? escape(JSON.stringify(channels)) : "NULL";
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Bot_Record (Name, Value, Achieved, Channels) VALUES (${escape(name)}, ${Number(value)}, ${escape(new SupiDate().sqlDateTime())}, ${channelsSql})
		ON DUPLICATE KEY UPDATE Value = VALUES(Value), Achieved = VALUES(Achieved), Channels = VALUES(Channels)
	`);
	return true;
};
