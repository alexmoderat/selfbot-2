import type { SupiDate } from "supi-core";
import type { Channel } from "../classes/channel.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { pubsub } from "./pubsub.ts";
import { cleanTimes } from "../utils/tweet-notify.ts";
import { recordUse, setUseDetail } from "../utils/notify-use.ts";
import { fmtLengthShort } from "../utils/streamer-streak.ts";

/**
 * Benachrichtigungen, aus sb-v2s singletons/notifications.ts:
 *   live  - Streamer geht an/aus (PubSub video-playback-by-id), Ansage in den eingetragenen Channels
 *   title - Streamer aendert den Titel (broadcast-settings-update), Ping an die Abonnenten (titlenotify)
 *   ban   - Account bekommt einen Twitch-Ban (crons/ban-watch)
 * Die Streamer muessen weder gejoint noch gemoddet sein. sb-v2s via_bot (Haupt-/Utility-Bot) entfaellt - ein Bot.
 */

// Doppelte stream-up/-down-Meldungen unterdruecken; 60 s statt 5 min, damit echtes schnelles Flackern durchkommt
// (ninou2, 27.08.2026: zweite Offline-Meldung kam nie)
const DEDUPE_MS = 60_000;
const TITLE_RETRIES = 8;
const TITLE_RETRY_MS = 2000;

const lastOnline = new Map<string, number>();
const lastOffline = new Map<string, number>();

type LiveEntry = { Channel: number; Streamer_Login: string; Message: string | null; Times: number; Enabled: boolean; };

export const escape = (value: string) => `'${core.Query.escapeString(value)}'`;

/* ---------- Abos ---------- */

export const watchStreamer = (streamerId: string) => pubsub.subscribeTopic(`video-playback-by-id.${streamerId}`);
export const watchTitle = (streamerId: string) => pubsub.subscribeTopic(`broadcast-settings-update.${streamerId}`);

/** Alle hinterlegten Streamer abonnieren (Start und crons/notify-resync); doppelte Topics ueberspringt pubsub */
export const subscribeAll = async () => {
	const live = await core.Query.getRecordset<string[]>(rs => rs
		.select("DISTINCT Streamer_ID")
		.from("selfbot2_data", "Notify_Live")
		.flat("Streamer_ID")
	);
	const title = await core.Query.getRecordset<string[]>(rs => rs
		.select("DISTINCT Streamer_ID")
		.from("selfbot2_data", "Title_Notify")
		.flat("Streamer_ID")
	);

	// Kategoriewechsel fuer "games played" kommen ueber broadcast-settings - auch fuer notify-live-Streamer
	for (const id of live) {
		watchStreamer(id);
		watchTitle(id);
	}
	for (const id of title) {
		watchTitle(id);
	}

	return { live: live.length, title: title.length };
};

/* ---------- Texte (rein, getestet) ---------- */

/** "3h 12min", unter einer Stunde mit Sekunden (ninou2, 27.08.2026) */
export const formatNotifyDuration = (ms: number) => {
	const h = Math.floor(ms / 3_600_000);
	const m = Math.floor((ms % 3_600_000) / 60_000);
	const s = Math.floor((ms % 60_000) / 1000);
	const parts = [];
	if (h) parts.push(`${h}h`);
	if (m) parts.push(`${m}min`);
	if (s && !h) parts.push(`${s}s`);
	return parts.join(" ") || "0min";
};

/**
 * "[Slay the Spire II] 1h [Gamble with your friends] 6h 3min" aus Startspiel und Wechseln (ninou2, 03./05.10.2026);
 * ohne echten Wechsel null - sonst stuende dieselbe Dauer zweimal da (ninou2, 13.10.2026)
 */
export const gamesPlayedText = (startedMs: number, startGame: string | null, changes: readonly { changedMs: number; game: string | null; }[], now = Date.now()) => {
	if (changes.length === 0) {
		return null;
	}

	const segments = [
		{ game: startGame ?? "no category", startMs: startedMs },
		...changes.map(i => ({ game: i.game ?? "no category", startMs: i.changedMs }))
	];
	const totals = new Map<string, number>();
	segments.forEach((segment, i) => {
		const end = (i + 1 < segments.length) ? segments[i + 1].startMs : now;
		totals.set(segment.game, (totals.get(segment.game) ?? 0) + Math.max(0, end - segment.startMs));
	});

	const parts = [];
	for (const [game, ms] of totals) {
		const min = Math.floor(ms / 60_000);
		if (min < 1) {
			continue;
		}
		const h = Math.floor(min / 60);
		const m = min % 60;
		parts.push(`[${game}] ${(min < 60) ? `${min}min` : (m) ? `${h}h ${m}min` : `${h}h`}`);
	}

	return (parts.length > 0) ? parts.join(" ") : null;
};

/** "Streaming (Kategorie) : Titel" (ninou2, 13.10.2026: "say the category between ( )") */
export const formatStreamingPart = (info: { title: string; gameName: string | null; }) => (
	(info.gameName) ? `Streaming (${info.gameName}) : ${info.title}` : info.title
);

export const formatOfflineText = (login: string, gamesPart: string | null, lastGame: string | null, durationMs: number | null) => {
	const durationPart = (durationMs !== null) ? ` ⏱️They streamed for ${formatNotifyDuration(durationMs)} ⏱️` : "";
	return (gamesPart)
		? `@${login} is now offline! games played: ${gamesPart}.${durationPart}`
		: `@${login} is now offline!${(lastGame) ? ` Last game played: [${lastGame}].` : ""}${durationPart}`;
};

// Leerzeichen in den Anfuehrungszeichen, damit Emotes am Titelrand erkannt werden; Streamer mit @.
// Live: wie lange schon (ninou2, 10.11.2026), "[at ⏱1h 20min]"; offline bleibt die Klammer weg.
// custom: eigener Zusatztext des Abonnenten (ninou2, 13.11.2026)
export const formatTitleChange = (users: readonly string[], login: string, title: string, game: string | null | undefined, liveMs: number | null = null, custom = "") => (
	`${users.map(i => `@${i}`).join(" ")} — @${login} changed their title: " ${title.trim()} "${(game) ? ` (Category: ${game})` : ""}${(liveMs !== null) ? ` [at ⏱${fmtLengthShort(liveMs)}]` : ""}${(custom) ? ` ${custom}` : ""}`
);

/* ---------- live ---------- */

const getEntries = async (streamerId: string) => await core.Query.getRecordset<LiveEntry[]>(rs => rs
	.select("Channel", "Streamer_Login", "Message", "Times", "Enabled")
	.from("selfbot2_data", "Notify_Live")
	.where("Streamer_ID = %s", streamerId)
);

const sendTo = async (channelId: number, text: string) => {
	const channel = sb.Channel.get(channelId);
	if (channel && channel.Mode !== "Inactive") {
		await channel.send(text).catch((e: unknown) => console.warn(`[notifications] #${channel.Name}`, e));
		return true;
	}

	return false;
};

/**
 * Titel direkt von Twitch, mit Wiederholung: das PubSub-Event kommt oft vor Helix /streams (ninou2, 01.08.2026),
 * bis zu ~14 s. Laeuft im Hintergrund, die Live-Ansage wartet nicht darauf (ninou2, 13.10.2026: "20-30s")
 */
const fetchLiveStreamInfo = async (streamerId: string) => {
	for (let attempt = 1; attempt <= TITLE_RETRIES; attempt++) {
		const response = await core.Got.get("Helix")<{ data: { title: string; game_name: string; }[]; }>({
			url: "streams",
			searchParams: { user_id: streamerId }
		}).catch(() => null);

		const stream = (response?.ok) ? response.body.data[0] : undefined;
		if (stream?.title) {
			return { title: stream.title, gameName: stream.game_name || null };
		}
		if (attempt < TITLE_RETRIES) {
			await new Promise(resolve => setTimeout(resolve, TITLE_RETRY_MS));
		}
	}
	return null;
};

export const announceStreamState = async (streamerId: string, isOnline: boolean) => {
	const seen = (isOnline) ? lastOnline : lastOffline;
	const last = seen.get(streamerId);
	if (last && Date.now() - last < DEDUPE_MS) {
		return;
	}
	seen.set(streamerId, Date.now());

	const entries = await getEntries(streamerId);
	if (entries.length === 0) {
		return;
	}

	const login = entries[0].Streamer_Login;
	// auf OFF: keine Ansage, aber die uses laufen weiter - erst Loeschen beendet das (ninou2, 03.12.2026)
	const active = entries.filter(i => i.Enabled);
	if (isOnline) {
		// Start in der DB, damit die Offline-Ansage einen Neustart uebersteht (ninou2, 27./28.08.2026)
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Notify_Stream_State (Streamer_ID, Started, Game) VALUES (${escape(streamerId)}, NOW(3), NULL)
			ON DUPLICATE KEY UPDATE Started = NOW(3), Game = NULL
		`);
		await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Game_Change WHERE Streamer_ID = ${escape(streamerId)}`);

		const useIds: number[] = [];
		for (const entry of entries) {
			// Anzahl 1-5 (ninou2, 13.11.2026)
			let sent = !entry.Enabled;
			for (let i = 0; entry.Enabled && i < cleanTimes(entry.Times); i++) {
				sent = await sendTo(entry.Channel, `@${login} is now live!${(entry.Message) ? ` ${entry.Message}` : ""}`);
			}
			if (sent) {
				const useId = await recordUse("live", entry.Channel, 0, streamerId);
				if (useId !== null) {
					useIds.push(useId);
				}
			}
		}
		console.log(`[notifications] ${login} live -> ${active.length} Channel(s)`);

		void fetchLiveStreamInfo(streamerId).then(async (info) => {
			if (!info) {
				return;
			}
			await core.Query.raw(`UPDATE selfbot2_data.Notify_Stream_State SET Game = ${(info.gameName) ? escape(info.gameName) : "NULL"} WHERE Streamer_ID = ${escape(streamerId)}`).catch(() => {});
			await setUseDetail(useIds, formatStreamingPart(info));
			for (const entry of active) {
				await sendTo(entry.Channel, `@${login}: ${formatStreamingPart(info)}`);
			}
		}).catch(() => {});
		return;
	}

	const state = await core.Query.getRecordset<{ Started: SupiDate; Game: string | null; } | undefined>(rs => rs
		.select("Started", "Game")
		.from("selfbot2_data", "Notify_Stream_State")
		.where("Streamer_ID = %s", streamerId)
		.single()
	);
	const changes = (state)
		? await core.Query.getRecordset<{ Changed: SupiDate; Game: string | null; }[]>(rs => rs
			.select("Changed", "Game")
			.from("selfbot2_data", "Notify_Game_Change")
			.where("Streamer_ID = %s", streamerId)
			.orderBy("Changed ASC")
		)
		: [];
	await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Stream_State WHERE Streamer_ID = ${escape(streamerId)}`);
	await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Game_Change WHERE Streamer_ID = ${escape(streamerId)}`);

	const startedMs = (state) ? state.Started.valueOf() : null;
	const gamesPart = (startedMs !== null)
		? gamesPlayedText(startedMs, state?.Game ?? null, changes.map(i => ({ changedMs: i.Changed.valueOf(), game: i.Game })))
		: null;
	const text = formatOfflineText(login, gamesPart, state?.Game ?? null, (startedMs !== null) ? Date.now() - startedMs : null);
	for (const entry of active) {
		await sendTo(entry.Channel, text);
	}
	console.log(`[notifications] ${login} offline -> ${active.length} Channel(s)`);
};

/** Kategoriewechsel waehrend eines laufenden notify-live-Streams merken */
export const recordGameChange = async (streamerId: string, game: string | null) => {
	const running = await core.Query.getRecordset<number | undefined>(rs => rs
		.select("1 AS Running")
		.from("selfbot2_data", "Notify_Stream_State")
		.where("Streamer_ID = %s", streamerId)
		.single()
		.flat("Running")
	);
	if (running) {
		await core.Query.raw(`INSERT INTO selfbot2_data.Notify_Game_Change (Streamer_ID, Game) VALUES (${escape(streamerId)}, ${(game) ? escape(game) : "NULL"})`);
	}
};

/* ---------- title ---------- */

/** Seit wann live (ms), offline/unbekannt null */
const fetchLiveSince = async (streamerId: string) => {
	const response = await core.Got.get("Helix")<{ data: { started_at?: string; }[]; }>({ url: "streams", searchParams: { user_id: streamerId } }).catch(() => null);
	const startedAt = (response?.ok) ? response.body.data[0]?.started_at : undefined;
	const startedMs = (startedAt) ? Date.parse(startedAt) : Number.NaN;
	return (Number.isNaN(startedMs)) ? null : Math.max(0, Date.now() - startedMs);
};

export const announceTitleChange = async (streamerId: string, title: string, game: string | null | undefined) => {
	const rows = await core.Query.getRecordset<{ Channel: number; Streamer_Login: string; User_Alias: number; Message: string | null; Times: number; Enabled: boolean; }[]>(rs => rs
		.select("Channel", "Streamer_Login", "User_Alias", "Message", "Times", "Enabled")
		.from("selfbot2_data", "Title_Notify")
		.where("Streamer_ID = %s", streamerId)
	);
	if (rows.length === 0) {
		return;
	}

	const liveMs = await fetchLiveSince(streamerId);
	// Je Channel und Zusatztext eine Meldung; gleicher Text = zusammen angepingt
	const groups = new Map<string, { channel: number; message: string; times: number; enabled: boolean; users: string[]; ids: number[]; }>();
	for (const row of rows) {
		const user = await sb.User.get(row.User_Alias);
		if (user) {
			const message = row.Message ?? "";
			const times = cleanTimes(row.Times);
			const enabled = Boolean(row.Enabled);
			const key = `${row.Channel}\u0000${message}\u0000${times}\u0000${enabled}`;
			const group = groups.get(key) ?? { channel: row.Channel, message, times, enabled, users: [], ids: [] };
			group.ids.push(Number(row.User_Alias));
			group.users.push(user.Name);
			groups.set(key, group);
		}
	}

	for (const { channel, message, times, enabled, users, ids } of groups.values()) {
		let sent = !enabled;
		for (let i = 0; enabled && i < times; i++) {
			sent = await sendTo(channel, formatTitleChange(users, rows[0].Streamer_Login, title, game, liveMs, message));
		}
		if (sent) {
			for (const id of ids) {
				await recordUse("title", channel, id, streamerId, `${title.trim()}${(game) ? ` (Category: ${game})` : ""}`);
			}
		}
	}
	console.log(`[notifications] Titelwechsel ${rows[0].Streamer_Login} -> ${rows.length} Abonnent(en), ${groups.size} Meldung(en)`);
};

/* ---------- ban ---------- */

export const announceBan = async (channel: Channel, login: string, reason: string, customMessage: string | null) => {
	const base = `${login} has received a Twitch ban. Reason: ${reason}`;
	await channel.send((customMessage) ? `${base} ${customMessage}` : base);
	console.log(`[notifications] Ban-Notify: ${login} in #${channel.Name} (${reason})`);
};

/** Streamer-Login -> Twitch-User (fuer die Commands) */
export const resolveStreamer = async (login: string) => await fetchTwitchUser(login).catch(() => null);
