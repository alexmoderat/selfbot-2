import { SupiDate } from "supi-core";
import type { User } from "../classes/user.ts";

/**
 * Offene Reminder eines Nutzers fuer die Dashboard-Seite "My reminders" (ninou2, 03.11.2026: "make [it its] own [page] on the
 * website with a button to remove any [you] want"). In Channels des utility-bots laufen sie ueber dessen Tabellen in chat_data,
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

const escape = (value: string) => core.Query.escapeString(value);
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
	const name = escape(user.Name.toLowerCase());
	const [timed, next, own] = await Promise.all([
		core.Query.raw(`SELECT id, channel, message, due_at, created_at FROM chat_data.reminders WHERE LOWER(username) = '${name}' ORDER BY due_at`) as Promise<{ id: number; channel: string; message: string; due_at: Date; created_at: Date; }[]>,
		core.Query.raw(`SELECT id, channel, message, set_by, created_at FROM chat_data.user_reminders WHERE LOWER(target_user) = '${name}' ORDER BY created_at`) as Promise<{ id: number; channel: string; message: string; set_by: string; created_at: Date; }[]>,
		listSelfbot(user)
	]);
	// ninou2, 07.11.2026: "the list should include all reminders a user set" -- auch die fuer andere gesetzten
	const setForOthers = await core.Query.raw(`SELECT id, channel, message, target_user, created_at FROM chat_data.user_reminders WHERE LOWER(set_by) = '${name}' AND LOWER(target_user) <> '${name}' ORDER BY created_at`) as { id: number; channel: string; message: string; target_user: string; created_at: Date; }[];

	return [
		...timed.map(i => ({ source: "utility-timed" as const, id: Number(i.id), text: i.message, when: delta(new SupiDate(i.due_at)), where: `#${i.channel}`, ...createdFields(i.created_at), dueAt: new SupiDate(i.due_at).valueOf(), editable: true })),
		...next.map(i => ({ source: "utility-next" as const, id: Number(i.id), text: i.message, when: "on the next message", where: `from @${i.set_by}, #${i.channel}`, ...createdFields(i.created_at), dueAt: null, editable: i.set_by.toLowerCase() === user.Name.toLowerCase() })),
		...setForOthers.map(i => ({ source: "utility-next" as const, id: Number(i.id), text: i.message, when: "on their next message", where: `for @${i.target_user}, #${i.channel}`, ...createdFields(i.created_at), dueAt: null, editable: true })),
		...own
	];
};

/** Nur eigene Reminder: die WHERE-Klausel bzw. der Vergleich prueft den Besitzer, fremde IDs tun nichts */
export const removeReminder = async (user: User, source: ReminderSource, id: number) => {
	const name = escape(user.Name.toLowerCase());
	if (source === "utility-timed") {
		await core.Query.raw(`DELETE FROM chat_data.reminders WHERE id = ${id} AND LOWER(username) = '${name}'`);
	}
	else if (source === "utility-next") {
		await core.Query.raw(`DELETE FROM chat_data.user_reminders WHERE id = ${id} AND (LOWER(target_user) = '${name}' OR LOWER(set_by) = '${name}')`);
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
	const name = escape(user.Name.toLowerCase());
	const value = escape(text);
	if (source === "utility-timed") {
		const result = await core.Query.raw(`UPDATE chat_data.reminders SET message = '${value}' WHERE id = ${id} AND LOWER(username) = '${name}'`) as { affectedRows?: number; };
		return (result.affectedRows ?? 0) > 0;
	}
	else if (source === "utility-next") {
		const result = await core.Query.raw(`UPDATE chat_data.user_reminders SET message = '${value}' WHERE id = ${id} AND LOWER(set_by) = '${name}'`) as { affectedRows?: number; };
		return (result.affectedRows ?? 0) > 0;
	}

	const reminder = sb.Reminder.get(id);
	if (!reminder || reminder.User_From !== user.ID || reminder.Text === null) {
		return false;
	}

	await reminder.setText(text);
	return true;
};
