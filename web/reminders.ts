import { SupiDate } from "supi-core";
import type { User } from "../classes/user.ts";
import { query } from "../utils/utility-db.ts";

/**
 * Offene Reminder eines Nutzers fuer die Dashboard-Seite "My reminders" (ninou2, 03.11.2026: "make [it its] own [page] on the
 * website with a button to remove any [you] want"). In Channels des utility-bots laufen sie ueber dessen Tabellen in Postgres (utility_next, utils/utility-db.ts),
 * sonst ueber den selfbot. Die Crons beider Bots lesen die Tabellen bei jedem Lauf, ein Loeschen wirkt also sofort.
 */
export type ReminderSource = "utility-timed" | "utility-next" | "selfbot";
/**
 * created/dueAt/createdAt fuer die Sortierung auf der Seite (ninou2, 07.11.2026: "there when and where, i suggest to add a 3rd
 * option to sort them date they were created"). dueAt null = "on the next message".
 */
export type WebReminder = {
	source: ReminderSource; id: number; text: string; when: string; where: string;
	created: string; createdAt: number; dueAt: number | null;
	/** Nur selbst geschriebene Reminder sind bearbeitbar, nicht die, die andere fuer einen gesetzt haben */
	editable: boolean;
};

export const MAX_REMINDER_TEXT = 400;

const delta = (date: SupiDate) => core.Utils.timeDelta(date);

export const isReminderSource = (value: unknown): value is ReminderSource => (
	value === "utility-timed" || value === "utility-next" || value === "selfbot"
);

const listSelfbot = async (user: User): Promise<WebReminder[]> => {
	const own = sb.Reminder.data.get(user.ID) ?? [];
	const outgoing = [...sb.Reminder.data.values()].flat().filter(i => i.User_From === user.ID && i.User_To !== user.ID);
	const list: WebReminder[] = [];
	for (const reminder of [...own, ...outgoing]) {
		const incoming = (reminder.User_To === user.ID);
		const otherId = (incoming) ? reminder.User_From : reminder.User_To;
		const other = (otherId && otherId !== user.ID) ? (await sb.User.get(otherId))?.Name : null;
		const channel = (reminder.Channel) ? sb.Channel.get(reminder.Channel)?.Name : null;
		const who = (other) ? `${(incoming) ? "from" : "for"} @${other}, ` : "";
		list.push({
			source: "selfbot",
			id: reminder.ID,
			text: reminder.Text ?? "(ping)",
			when: (reminder.Schedule) ? delta(reminder.Schedule) : "on the next message",
			where: `${who}${(channel) ? `#${channel}` : "private"}`,
			created: delta(reminder.Created),
			createdAt: reminder.Created.valueOf(),
			dueAt: (reminder.Schedule) ? reminder.Schedule.valueOf() : null,
			editable: reminder.User_From === user.ID && reminder.Text !== null
		});
	}

	return list;
};

const createdFields = (value: Date) => {
	const date = new SupiDate(value);
	return { created: delta(date), createdAt: date.valueOf() };
};

export const listReminders = async (user: User): Promise<WebReminder[]> => {
	const name = user.Name.toLowerCase();
	const [timed, next, own] = await Promise.all([
		query<{ id: number; channel: string; message: string; due_at: Date; created_at: Date; }>("SELECT id, channel, message, due_at, created_at FROM reminders WHERE LOWER(username) = ? ORDER BY due_at", [name]),
		query<{ id: number; channel: string; message: string; set_by: string; created_at: Date; }>("SELECT id, channel, message, set_by, created_at FROM user_reminders WHERE LOWER(target_user) = ? ORDER BY created_at", [name]),
		listSelfbot(user)
	]);
	// ninou2, 07.11.2026: "the list should include all reminders a user set" -- auch die fuer andere gesetzten
	const setForOthers = await query<{ id: number; channel: string; message: string; target_user: string; created_at: Date; }>("SELECT id, channel, message, target_user, created_at FROM user_reminders WHERE LOWER(set_by) = ? AND LOWER(target_user) <> ? ORDER BY created_at", [name, name]);

	return [
		...timed.map(i => ({ source: "utility-timed" as const, id: Number(i.id), text: i.message, when: delta(new SupiDate(i.due_at)), where: `#${i.channel}`, ...createdFields(i.created_at), dueAt: new SupiDate(i.due_at).valueOf(), editable: true })),
		...next.map(i => ({ source: "utility-next" as const, id: Number(i.id), text: i.message, when: "on the next message", where: `from @${i.set_by}, #${i.channel}`, ...createdFields(i.created_at), dueAt: null, editable: i.set_by.toLowerCase() === user.Name.toLowerCase() })),
		...setForOthers.map(i => ({ source: "utility-next" as const, id: Number(i.id), text: i.message, when: "on their next message", where: `for @${i.target_user}, #${i.channel}`, ...createdFields(i.created_at), dueAt: null, editable: true })),
		...own
	];
};

/**
 * Vergangene Reminder (ninou2, 08.11.2026: "add a button called HISTORY"): empfangene und fuer andere gesetzte, aus beiden
 * Bots. Die Zeitraum-Auswahl (Monat/Jahr/All time) laeuft auf der Seite, damit sie in der Zeitzone des Betrachters rechnet.
 */
export type WebReminderHistory = {
	source: "utility" | "selfbot"; id: number; text: string; when: string; dueAt: number | null; where: string;
	created: string; createdAt: number; cancelled: boolean;
};

/** "from @x, #channel" / "for @x, #channel" / "#channel" - wie in der Liste der offenen Reminder */
export const historyWhere = (me: string, to: string, from: string | null, place: string) => {
	const self = me.toLowerCase();
	if (to.toLowerCase() !== self) {
		return `for @${to}, ${place}`;
	}

	return (from && from.toLowerCase() !== self) ? `from @${from}, ${place}` : place;
};

const pastDate = (value: Date | null) => {
	const date = (value) ? new SupiDate(value) : null;
	return { when: (date) ? delta(date) : "on the next message", dueAt: date?.valueOf() ?? null };
};

export const listReminderHistory = async (user: User): Promise<WebReminderHistory[]> => {
	const name = user.Name.toLowerCase();
	const [utility, selfbot] = await Promise.all([
		query<{ id: number; channel: string; username: string; set_by: string | null; message: string; created_at: Date; due_at: Date | null; finished_at: Date | null; cancelled: boolean; }>(
			"SELECT id, channel, username, set_by, message, created_at, due_at, finished_at, cancelled FROM reminder_history WHERE LOWER(username) = ? OR LOWER(set_by) = ?", [name, name]
		),
		core.Query.raw(`SELECT ID, User_From, User_To, Channel, Text, Created, Schedule, Cancelled FROM selfbot2_core.Reminder_History WHERE User_To = ${user.ID} OR User_From = ${user.ID}`) as Promise<{ ID: number; User_From: number | null; User_To: number; Channel: number | null; Text: string | null; Created: Date; Schedule: Date | null; Cancelled: number | null; }[]>
	]);

	const otherIds = [...new Set(selfbot.flatMap(i => [i.User_From, i.User_To]).filter((i): i is number => Boolean(i) && i !== user.ID))];
	const others = new Map<number, string>();
	for (const id of otherIds) {
		const other = await sb.User.get(id);
		if (other) {
			others.set(id, other.Name);
		}
	}
	const nameOf = (id: number | null) => (id === user.ID) ? user.Name : (id ? others.get(id) ?? null : null);

	return [
		...utility.map(i => ({
			source: "utility" as const,
			id: Number(i.id),
			text: i.message,
			...pastDate(i.finished_at ?? i.due_at),
			where: historyWhere(user.Name, i.username, i.set_by, `#${i.channel}`),
			...createdFields(i.created_at),
			cancelled: Boolean(i.cancelled)
		})),
		...selfbot.map((i) => {
			const channel = (i.Channel) ? sb.Channel.get(i.Channel)?.Name : null;
			return {
				source: "selfbot" as const,
				id: Number(i.ID),
				text: i.Text ?? "(ping)",
				...pastDate(i.Schedule),
				where: historyWhere(user.Name, nameOf(i.User_To) ?? "unknown", nameOf(i.User_From), (channel) ? `#${channel}` : "private"),
				...createdFields(i.Created),
				cancelled: Boolean(i.Cancelled)
			};
		})
	];
};

const PERIOD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Anzahl pro Zeitraum nach Erstellungsdatum (UTC), fuer !howmanyreminders */
export const reminderPeriodCounts = (createdAts: readonly (Date | string | number)[], now = new Date()) => {
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth();
	const dates = createdAts.map(i => new Date(i));
	const inYear = dates.filter(i => i.getUTCFullYear() === year);
	return {
		all: dates.length,
		year: inYear.length,
		yearLabel: String(year),
		month: inYear.filter(i => i.getUTCMonth() === month).length,
		monthLabel: `${PERIOD_MONTHS[month]} ${year}`
	};
};

/** Entfernte Utility-Reminder landen als "Removed" in der History (die Zustellung archiviert der utility-bot selbst) */
const archiveRemoved = async (sql: string, values: readonly unknown[]) => {
	try {
		await query(sql, values);
	}
	catch (e) {
		console.warn("reminder_history: Archivieren fehlgeschlagen", e);
	}
};

/** Nur eigene Reminder: die WHERE-Klausel bzw. der Vergleich prueft den Besitzer, fremde IDs tun nichts */
export const removeReminder = async (user: User, source: ReminderSource, id: number) => {
	const name = user.Name.toLowerCase();
	if (source === "utility-timed") {
		await archiveRemoved(
			"INSERT INTO reminder_history (original_id, kind, channel, username, set_by, message, created_at, due_at, finished_at, cancelled) SELECT id, 'timed', channel, username, username, message, created_at, due_at, now(), true FROM reminders WHERE id = ? AND LOWER(username) = ? ON CONFLICT DO NOTHING",
			[Number(id), name]
		);
		await query("DELETE FROM reminders WHERE id = ? AND LOWER(username) = ?", [Number(id), name]);
	}
	else if (source === "utility-next") {
		await archiveRemoved(
			"INSERT INTO reminder_history (original_id, kind, channel, username, set_by, message, created_at, finished_at, cancelled) SELECT id, 'next', channel, target_user, set_by, message, created_at, now(), true FROM user_reminders WHERE id = ? AND (LOWER(target_user) = ? OR LOWER(set_by) = ?) ON CONFLICT DO NOTHING",
			[Number(id), name, name]
		);
		await query("DELETE FROM user_reminders WHERE id = ? AND (LOWER(target_user) = ? OR LOWER(set_by) = ?)", [Number(id), name, name]);
	}
	else {
		const reminder = sb.Reminder.get(id);
		if (reminder && (reminder.User_To === user.ID || reminder.User_From === user.ID)) {
			await reminder.deactivate(true, true);
		}
	}
};

/** Text eines selbst geschriebenen Reminders aendern; false = nicht gefunden oder nicht der eigene */
export const editReminder = async (user: User, source: ReminderSource, id: number, text: string): Promise<boolean> => {
	const name = user.Name.toLowerCase();
	if (source === "utility-timed") {
		const result = await query("UPDATE reminders SET message = ? WHERE id = ? AND LOWER(username) = ?", [text, Number(id), name]);
		return (result.affectedRows ?? 0) > 0;
	}
	else if (source === "utility-next") {
		const result = await query("UPDATE user_reminders SET message = ? WHERE id = ? AND LOWER(set_by) = ?", [text, Number(id), name]);
		return (result.affectedRows ?? 0) > 0;
	}

	const reminder = sb.Reminder.get(id);
	if (!reminder || reminder.User_From !== user.ID || reminder.Text === null) {
		return false;
	}

	await reminder.setText(text);
	return true;
};
