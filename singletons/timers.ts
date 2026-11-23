import { randomUUID } from "node:crypto";
import type { SupiDate } from "supi-core";
import type { Channel } from "../classes/channel.ts";
import { timerName, type TimerState } from "../utils/timers.ts";

// Timer pro Channel (Tabelle Channel_Timer): Speicherung fuer commands/timer, Versand in crons/timers.
// Die Liste der aktiven Timer liegt im Speicher (der Cron tickt jede Sekunde); Aenderungen machen sie ungueltig.

type TimerRecord = {
	ID: number;
	UUID: string;
	Channel: number;
	Message: string;
	Interval_Seconds: number;
	Online_Only: boolean;
	Offline_Only: boolean;
	Live_Channel: number | null;
	Sync_Group: string | null;
	Enabled: boolean;
	Last_Sent: SupiDate | null;
	Created_By: string | null;
};
export type TimerRow = Omit<TimerRecord, "Last_Sent"> & TimerState;
export type TimerValues = Partial<Pick<TimerRow, "Message" | "Interval_Seconds" | "Online_Only" | "Offline_Only" | "Live_Channel" | "Sync_Group" | "Enabled">>;

const COLUMNS = ["ID", "UUID", "Channel", "Message", "Interval_Seconds", "Online_Only", "Offline_Only", "Live_Channel", "Sync_Group", "Enabled", "Last_Sent", "Created_By"] as const;
const CACHE_TTL = 30_000;
// Bei Intervallen unter einer Minute wuerde jedes Senden die DB beschreiben - dann nur im Speicher merken
const PERSIST_FROM_SECONDS = 60;

/** Zuletzt gesendet laut Speicher (aktueller als die DB bei kurzen Intervallen) */
const sentAt = new Map<number, number>();
let cache: { rows: TimerRow[]; at: number; } | null = null;

const toRow = (i: TimerRecord): TimerRow => {
	const fromDb = (i.Last_Sent) ? Number(i.Last_Sent.valueOf()) : null;
	const memory = sentAt.get(i.ID) ?? null;
	return { ...i, Last_Sent: (fromDb !== null && memory !== null) ? Math.max(fromDb, memory) : (memory ?? fromDb) };
};

export const invalidate = () => {
	cache = null;
};

export const list = async (channel: Channel) => (await core.Query.getRecordset<TimerRecord[]>(rs => rs
	.select(...COLUMNS)
	.from("selfbot2_data", "Channel_Timer")
	.where("Channel = %n", channel.ID)
	.orderBy("ID ASC")
)).map(toRow);

/** Alle aktiven Timer, bis zu 30 s zwischengespeichert */
export const listEnabled = async (): Promise<TimerRow[]> => {
	if (cache && Date.now() - cache.at < CACHE_TTL) {
		return cache.rows.map(i => ({ ...i, Last_Sent: sentAt.get(i.ID) ?? i.Last_Sent }));
	}

	const rows = (await core.Query.getRecordset<TimerRecord[]>(rs => rs
		.select(...COLUMNS)
		.from("selfbot2_data", "Channel_Timer")
		.where("Enabled = %b", true)
	)).map(toRow);
	cache = { rows, at: Date.now() };
	return rows;
};

/** Timer per Name (erste 8 Zeichen der UUID), UUID-Anfang oder #ID unter den gegebenen */
export const find = (timers: readonly TimerRow[], key: string) => {
	const text = key.trim().toLowerCase().replace(/^name:/, "");
	if (!text) {
		return null;
	}

	const byId = /^#\d+$/.test(text) ? timers.find(i => i.ID === Number(text.slice(1))) : null;
	if (byId) {
		return byId;
	}

	const hits = timers.filter(i => i.UUID.toLowerCase().startsWith(text) && (text.length >= 4 || timerName(i.UUID) === text));
	return (hits.length === 1) ? hits[0] : null;
};

export type NewTimer = {
	message: string;
	intervalSeconds: number;
	onlineOnly: boolean;
	offlineOnly: boolean;
	liveChannel: number | null;
	syncGroup: string | null;
	createdBy: string;
};

export const add = async (channel: Channel, timer: NewTimer) => {
	const uuid = randomUUID();
	const row = await core.Query.getRow("selfbot2_data", "Channel_Timer");
	row.setValues({
		UUID: uuid,
		Channel: channel.ID,
		Message: timer.message,
		Interval_Seconds: timer.intervalSeconds,
		Online_Only: timer.onlineOnly,
		Offline_Only: timer.offlineOnly,
		Live_Channel: timer.liveChannel,
		Sync_Group: timer.syncGroup,
		Created_By: timer.createdBy
	});
	await row.save();
	invalidate();
	return { id: row.values.ID as number, uuid };
};

export const update = async (timer: TimerRow, values: TimerValues) => {
	const row = await core.Query.getRow("selfbot2_data", "Channel_Timer");
	await row.load(timer.ID);
	row.setValues(values);
	await row.save({ skipLoad: true });
	invalidate();
};

export const remove = async (timer: TimerRow) => {
	const row = await core.Query.getRow("selfbot2_data", "Channel_Timer");
	await row.load(timer.ID);
	await row.delete();
	sentAt.delete(timer.ID);
	invalidate();
};

export const markSent = async (timer: TimerRow, now: number = Date.now()) => {
	sentAt.set(timer.ID, now);
	if (timer.Interval_Seconds >= PERSIST_FROM_SECONDS) {
		await core.Query.raw(`UPDATE selfbot2_data.Channel_Timer SET Last_Sent = NOW(3) WHERE ID = ${Number(timer.ID)}`);
	}
};
