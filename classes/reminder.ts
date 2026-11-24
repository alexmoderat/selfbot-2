import { SupiDate, SupiError } from "supi-core";

import { getConfig } from "../config.ts";
import { Filter } from "./filter.ts";
const {
	maxIncomingActiveReminders,
	maxOutgoingActiveReminders,
	maxIncomingScheduledReminders,
	maxOutgoingScheduledReminders
} = getConfig().values;

/**
 * Hoeheres Limit fuer aktive Reminder (ein- und ausgehend) einzelner User, sonst gilt das Supibot-Limit aus der Config.
 * ninou2, 07.11.2026: "i get my list max to 20"; alexmoderat: nur fuer ninou2, nicht fuer alle.
 */
const ACTIVE_LIMIT_OVERRIDES: ReadonlyMap<number, number> = new Map([
	[4293, 30] // ninou2 (30 seit 13.11.2026: "can i get a 30 limit please")
]);
export const activeLimitFor = (userID: number, fallback: number) => Math.max(fallback, ACTIVE_LIMIT_OVERRIDES.get(userID) ?? 0);

import { AwayFromKeyboard } from "./afk.ts";
import { Channel } from "./channel.ts";
import { User } from "./user.ts";
import { Template } from "./template.ts";

import { Platform } from "../platforms/template.ts";
import LongTimeout from "../utils/long-timeout.ts";
import { uploadToOwnHaste } from "../utils/haste.ts";

// Wie Supibots classes/reminder.ts. Weggelassen, weil es diese Systeme hier (noch) nicht gibt:
// Metriken, Banphrase-Pruefung der Texte (Block 2), Filter-Unping (Filter-Reminder-Sperren sind drin), Mirror,
// Links_Allowed und "stalkPrevention". Supibots Relay-Links auf die Website ersetzt ein Haste-Link.

type Type = "Reminder" | "Pingme" | "Deferred";
type ConstructorData = Pick<Reminder, "ID" | "User_From" | "User_To" | "Channel" | "Text" | "Created" | "Schedule" | "Private_Message" | "Type"> & {
	Platform: number;
};
type HistoryConstructorData = ConstructorData & { Cancelled: boolean; };

type CreateData = Omit<ConstructorData, "ID">;
type CreateResult = { success: true; cause: null; ID: Reminder["ID"] } | LimitCheckFailure;

export const REMINDER_ERROR_REASONS = {
	"scheduled-incoming": "That person has too many timed reminders pending for them on that day!",
	"scheduled-outgoing": "You have too many timed reminders pending on that day!",
	"public-incoming": "That person has too many public reminders pending!",
	"public-outgoing": "You have too many public reminders pending!",
	"private-incoming": "That person has too many private reminders pending!",
	"private-outgoing": "You have too many private reminders pending!",
	"existing-pingme": "You have too many private reminders pending!"
} as const;

type Cause = keyof typeof REMINDER_ERROR_REASONS;
type LimitCheckFailure = { success: false; cause: Cause; reason: typeof REMINDER_ERROR_REASONS[Cause]; };
type LimitCheckResult = { success: true; } | LimitCheckFailure;

const createUserMention = (user: User) => `@${user.Name}`;

/**
 * Represents a pending reminder from (usually) one user to another.
 * An active reminder will be printed into the chat once the target user is spotted.
 */
export class Reminder extends Template {
	/** Unique numeric ID. */
	readonly ID: number;
	/** The user who set the reminder up. When `null`, the reminder is a system reminder. */
	readonly User_From: User["ID"] | null;
	/** The user who the reminder is set up for. */
	readonly User_To: User["ID"];
	/** The channel the reminder was set up in - needed for timed reminders. */
	readonly Channel: Channel["ID"] | null;
	/** The text of the reminder; null for "ping `From` when `To` types a message". */
	Text: string | null;
	readonly Created: SupiDate;
	/** Schedule date of reminder, if it's timed. If null, reminder is tied to a user typing in chat. */
	readonly Schedule: SupiDate | null;
	/** If `true`, the reminder is sent via whispers instead of in the channel. */
	readonly Private_Message: boolean;
	readonly Platform: Platform;
	/**
	 * - "Reminder" reminds the target when they type in chat, or after some time
	 * - "Pingme" reminds the author when the target types in chat
	 * - "Deferred" reminds the target when they type after some time passed
	 */
	readonly Type: Type;

	timeout: LongTimeout | null = null;
	deactivated: boolean = false;

	/** All currently active reminders, keyed by the target recipient user's IDs. */
	static data: Map<User["ID"], Reminder[]> = new Map();
	static available: Map<Reminder["ID"], User["ID"]> = new Map();

	constructor (data: ConstructorData) {
		super();

		this.ID = data.ID;
		this.User_From = data.User_From;
		this.User_To = data.User_To;
		this.Channel = data.Channel;
		this.Text = data.Text;
		this.Created = data.Created;
		this.Schedule = data.Schedule;
		this.Private_Message = Boolean(data.Private_Message);
		this.Type = data.Type;

		const platformData = Platform.get(data.Platform);
		if (!platformData) {
			throw new SupiError({
				message: "Unknown platform provided for Reminder",
				args: { platform: data.Platform }
			});
		}

		this.Platform = platformData;
	}

	activateTimeout () {
		if (!this.Schedule || this.Type === "Deferred" || this.Type === "Pingme") {
			return this;
		}
		if (new SupiDate() > this.Schedule) {
			void this.deactivate(true, false);
			return this;
		}

		const text = this.Text;
		if (typeof text !== "string") {
			throw new SupiError({
				message: "Assert error: Scheduled reminder has no Text",
				args: { reminder: this.ID }
			});
		}

		this.timeout = new LongTimeout(async () => {
			const channelData = (this.Channel === null) ? null : Channel.get(this.Channel);
			const toUserData = await User.get(this.User_To);
			if (!toUserData) {
				throw new SupiError({
					message: "Reminder has no valid target user set up",
					args: { user: this.User_To }
				});
			}

			const fromUserData = (this.User_From === this.User_To)
				? toUserData
				: ((this.User_From) ? await User.get(this.User_From) : null);

			let message: string;
			const toMention = createUserMention(toUserData);
			if (this.User_From === this.User_To) {
				message = `${toMention}, reminder from yourself (${core.Utils.timeDelta(this.Created)}): ${text}`;
			}
			else if (!fromUserData) {
				message = `${toMention}, system reminder (${core.Utils.timeDelta(this.Created)}): ${text}`;
			}
			else {
				const fromMention = createUserMention(fromUserData);
				message = `${toMention}, timed reminder from ${fromMention} (${core.Utils.timeDelta(this.Created)}): ${text}`;
			}

			const statusAFK = AwayFromKeyboard.get(toUserData);
			if (statusAFK && channelData) {
				await Reminder.create({
					User_From: null,
					User_To: toUserData.ID,
					Platform: channelData.Platform.ID,
					Channel: channelData.ID,
					Created: new SupiDate(),
					Schedule: null,
					Type: "Reminder",
					Text: `You got a scheduled reminder (ID ${this.ID}) while you were AFK: ${message}`,
					Private_Message: true
				}, true);
			}

			if (this.Private_Message) {
				await this.Platform.pm(message, toUserData);
			}
			else if (!channelData) {
				throw new SupiError({
					message: "Cannot post a non-private reminder in an unspecified channel!",
					args: { reminderID: this.ID }
				});
			}
			else {
				await channelData.send(message);
			}

			await this.deactivate(true, false);
		}, Number(this.Schedule), true);

		return this;
	}

	/**
	 * Deactivates a reminder. Also deactivates it in database if required.
	 * @param permanent If true, the reminder was completed, and can be moved to the history table.
	 * @param cancelled If true, the reminder will be flagged as cancelled
	 */
	async deactivate (permanent: boolean, cancelled: boolean) {
		if (this.timeout) {
			this.timeout.clear();
		}

		await Reminder.#remove(this.ID, { cancelled, permanent });
		return this;
	}

	/** Text nachtraeglich aendern (Dashboard "My reminders", ninou2 07.11.2026: Text anklicken = bearbeiten) */
	async setText (text: string) {
		const row = await core.Query.getRow<ConstructorData>("selfbot2_core", "Reminder");
		await row.load(this.ID);
		row.values.Text = text;
		await row.save({ skipLoad: true });
		this.Text = text;
	}

	getCacheKey () {
		return `selfbot-reminder-${this.ID}`;
	}

	destroy () {
		if (!this.timeout) {
			return;
		}

		this.timeout.clear();
		this.timeout = null;
	}

	static async loadData () {
		const data = await core.Query.getRecordset<ConstructorData[]>(rs => rs
			.select("*")
			.from("selfbot2_core", "Reminder")
		);

		const threshold = new SupiDate().addYears(10).valueOf();
		for (const row of data) {
			// Skip scheduled reminders that are set to fire more than `threshold` in the future
			if (row.Schedule && row.Schedule.valueOf() > threshold) {
				continue;
			}

			const reminder = new Reminder(row);
			Reminder.#add(reminder);
		}
	}

	static async reloadData () {
		this.clear();
		await this.loadData();
	}

	static get (identifier: Reminder | Reminder["ID"]) {
		if (identifier instanceof Reminder) {
			return identifier;
		}

		const userID = Reminder.available.get(identifier);
		if (typeof userID !== "number") {
			return null;
		}

		return Reminder.data.get(userID)?.find(i => i.ID === identifier) ?? null;
	}

	static clear () {
		for (const reminderList of Reminder.data.values()) {
			for (const reminder of reminderList) {
				reminder.destroy();
			}
		}

		Reminder.available.clear();
		Reminder.data.clear();
	}

	/** Creates a new Reminder, and saves it to database. */
	static async create (data: CreateData, skipChecks = false): Promise<CreateResult> {
		if (!skipChecks && data.User_From !== null) {
			const limitResult = await Reminder.checkLimits(data.User_From, data.User_To, data.Schedule, data.Type);
			if (!limitResult.success) {
				return limitResult;
			}
		}

		const row = await core.Query.getRow<ConstructorData>("selfbot2_core", "Reminder");
		row.setValues({
			User_From: data.User_From,
			User_To: data.User_To,
			Channel: data.Channel ?? null,
			Text: data.Text ?? null,
			Created: new SupiDate(),
			Schedule: data.Schedule ?? null,
			Private_Message: data.Private_Message,
			Platform: data.Platform,
			Type: data.Type
		});

		await row.save({ skipLoad: false });

		const reminder = new Reminder(row.valuesObject);
		Reminder.#add(reminder);

		return {
			success: true,
			cause: null,
			ID: row.values.ID
		};
	}

	/** Fires all reminders waiting for the user's next message - called on every chat message */
	static async checkActive (targetUserData: User, channelData: Channel, displayName: string = targetUserData.Name) {
		const list = Reminder.data.get(targetUserData.ID);
		if (!list || list.length === 0) {
			return;
		}

		// ban type:reminder-prevention: Reminder dieser Absender feuern in diesem Channel nicht
		const excludedUserIDs = Filter.getReminderPreventions({ platform: channelData.Platform, channel: channelData });

		const now = SupiDate.now();
		const reminders = list.filter(i => (
			!i.deactivated
			&& ((i.Type === "Deferred" && i.Schedule && i.Schedule.valueOf() <= now) || (i.Type !== "Deferred" && !i.Schedule))
			&& !excludedUserIDs.includes(i.User_From)
		));

		if (reminders.length === 0) {
			return;
		}

		// Only set the triggering reminders to be inactive in memory. This is a necessary step to avoid re-sending
		// the reminders if tons of messages are being sent at the same time.
		// The reminders will be deactivated properly at the end.
		for (const reminder of reminders) {
			reminder.deactivated = true;
		}

		const reply = [];
		const privateReply = [];
		for (const reminder of reminders) {
			const fromUserData = (reminder.User_From) ? await User.get(reminder.User_From) : null;

			if (reminder.Type === "Pingme") {
				if (!fromUserData) {
					throw new SupiError({
						message: "Invalid User_From value in Pingme reminder"
					});
				}

				const reminderChannelData = (reminder.Channel) ? Channel.get(reminder.Channel) : null;
				const reminderPlatform = reminderChannelData?.Platform ?? reminder.Platform;

				let message = `${createUserMention(fromUserData)}, ${createUserMention(targetUserData)} just typed in channel ${channelData.getFullName()}`;
				if (reminder.Text) {
					message += `: ${reminder.Text}`;
				}

				if (reminder.Private_Message) {
					await reminderPlatform.pm(message, fromUserData);
				}
				else if (reminderChannelData) {
					await reminderChannelData.send(message);
				}

				// `Pingme` reminders do not follow the regular reminder logic, so continue to next iteration.
				continue;
			}

			if (reminder.Text === null) {
				throw new SupiError({
					message: "Missing Text property in non-Pingme reminder"
				});
			}

			const delta = core.Utils.timeDelta(reminder.Created);

			let reminderMessage;
			if (reminder.User_From === targetUserData.ID) {
				reminderMessage = `yourself - ${reminder.Text} (${delta})`;
			}
			else if (!fromUserData) {
				reminderMessage = `system reminder - ${reminder.Text} (${delta})`;
			}
			else {
				reminderMessage = `${createUserMention(fromUserData)} - ${reminder.Text} (${delta})`;
			}

			if (reminder.Private_Message) {
				privateReply.push(reminderMessage);
			}
			else {
				reply.push(reminderMessage);
			}
		}

		const userMention = `@${displayName},`;

		// Handle non-private reminders
		if (reply.length !== 0) {
			let message = `${userMention} reminder(s) from: ${reply.join("; ")}`;
			const limit = channelData.Platform.Message_Limit;

			// If the result message would be too long, post a list of reminder IDs instead with a link to the full texts.
			if (message.length > limit) {
				const publicReminders = reminders.filter(i => !i.Private_Message && i.Type !== "Pingme");
				const reminderIDs = publicReminders.map(i => i.ID);
				const link = await Reminder.createListLink(targetUserData, publicReminders);

				message = core.Utils.tag.trim `
					Hey ${userMention}
					you have ${reminderIDs.length} reminders, but they're too long to be posted.
					Check them here: ${link}
					or by ID: ${reminderIDs.join(" ")}
				`;
			}

			const [resultMessage] = core.Utils.partitionString(message, limit, 1);
			await channelData.send(resultMessage);
		}

		// Handle private reminders
		if (privateReply.length !== 0) {
			for (const privateReminder of privateReply) {
				await channelData.Platform.pm(`Private reminder: ${privateReminder}`, targetUserData);
			}

			await channelData.send(`Hey ${userMention} - I just private messaged you ${privateReply.length} private reminder(s) - make sure to check them out!`);
		}

		// Properly deactivate all reminders here - after all work has been done.
		await Promise.all(reminders.map(reminder => reminder.deactivate(true, false)));
	}

	/** Checks whether it is possible to set up a reminder for given user, respecting limits. */
	static async checkLimits (userFrom: User["ID"], userTo: User["ID"], schedule: Reminder["Schedule"], type: Type = "Reminder"): Promise<LimitCheckResult> {
		type Item = { Private_Message: Reminder["Private_Message"]; };
		const [incomingData, outgoingData] = await Promise.all([
			core.Query.getRecordset<Item[]>(rs => rs
				.select("Private_Message")
				.from("selfbot2_core", "Reminder")
				.where("(Type = %s AND Schedule IS NULL) OR (Type = %s AND Schedule IS NOT NULL)", "Reminder", "Deferred")
				.where("User_From IS NOT NULL") // Do not count system reminders
				.where("User_To = %n", userTo)
			),
			core.Query.getRecordset<Item[]>(rs => rs
				.select("Private_Message")
				.from("selfbot2_core", "Reminder")
				.where("Schedule IS NULL")
				.where("(Type = %s AND Schedule IS NULL) OR (Type = %s AND Schedule IS NOT NULL)", "Reminder", "Deferred")
				.where("User_From = %n", userFrom)
			)
		]);

		const [privateIncoming, publicIncoming] = core.Utils.splitByCondition(incomingData, (i: Item) => Boolean(i.Private_Message));
		const [privateOutgoing, publicOutgoing] = core.Utils.splitByCondition(outgoingData, (i: Item) => Boolean(i.Private_Message));

		const incomingLimit = activeLimitFor(userTo, maxIncomingActiveReminders);
		const outgoingLimit = activeLimitFor(userFrom, maxOutgoingActiveReminders);
		if (publicIncoming.length >= incomingLimit) {
			return { success: false, cause: "public-incoming", reason: REMINDER_ERROR_REASONS["public-incoming"] };
		}
		else if (publicOutgoing.length >= outgoingLimit) {
			return { success: false, cause: "public-outgoing", reason: REMINDER_ERROR_REASONS["public-outgoing"] };
		}
		else if (privateIncoming.length >= incomingLimit) {
			return { success: false, cause: "private-incoming", reason: REMINDER_ERROR_REASONS["private-incoming"] };
		}
		else if (privateOutgoing.length >= outgoingLimit) {
			return { success: false, cause: "private-outgoing", reason: REMINDER_ERROR_REASONS["private-outgoing"] };
		}

		if (schedule) {
			const [scheduledIncoming, scheduledOutgoing] = await Promise.all([
				core.Query.getRecordset<number | undefined>(rs => rs
					.select("COUNT(*) AS Count")
					.from("selfbot2_core", "Reminder")
					.where("Schedule IS NOT NULL")
					.where("User_To = %n", userTo)
					.where("Type <> %s", "Deferred")
					.where("DAY(Schedule) = %n", schedule.day)
					.where("MONTH(Schedule) = %n", schedule.month)
					.where("YEAR(Schedule) = %n", schedule.year)
					.groupBy("YEAR(Schedule)", "MONTH(Schedule)", "DAY(Schedule)")
					.single()
					.flat("Count")
				),
				core.Query.getRecordset<number | undefined>(rs => rs
					.select("COUNT(*) AS Count")
					.from("selfbot2_core", "Reminder")
					.where("Schedule IS NOT NULL")
					.where("User_From = %n", userFrom)
					.where("Type <> %s", "Deferred")
					.where("DAY(Schedule) = %n", schedule.day)
					.where("MONTH(Schedule) = %n", schedule.month)
					.where("YEAR(Schedule) = %n", schedule.year)
					.groupBy("YEAR(Schedule)", "MONTH(Schedule)", "DAY(Schedule)")
					.single()
					.flat("Count")
				)
			]);

			if ((scheduledIncoming ?? 0) >= maxIncomingScheduledReminders) {
				return { success: false, cause: "scheduled-incoming", reason: REMINDER_ERROR_REASONS["scheduled-incoming"] };
			}
			else if ((scheduledOutgoing ?? 0) >= maxOutgoingScheduledReminders) {
				return { success: false, cause: "scheduled-outgoing", reason: REMINDER_ERROR_REASONS["scheduled-outgoing"] };
			}
		}

		if (type === "Pingme") {
			const existingPingmeReminderID = await core.Query.getRecordset<number | undefined>(rs => rs
				.select("ID")
				.from("selfbot2_core", "Reminder")
				.where("Type = %s", "Pingme")
				.where("User_From = %n", userFrom)
				.where("User_To = %n", userTo)
				.flat("ID")
				.single()
			);

			if (existingPingmeReminderID) {
				return { success: false, cause: "existing-pingme", reason: REMINDER_ERROR_REASONS["existing-pingme"] };
			}
		}

		return { success: true };
	}

	/** Ersatz fuer Supibots Website-Relay: Haste-Seite mit den Reminder-Texten */
	static async createListLink (targetUser: User, reminders: Reminder[]) {
		const lines = [];
		for (const reminder of reminders) {
			const from = (reminder.User_From) ? await User.get(reminder.User_From) : null;
			const author = (reminder.User_From === targetUser.ID) ? "yourself" : (from?.Name ?? "system");
			lines.push(`ID ${reminder.ID} - from ${author} (${core.Utils.timeDelta(reminder.Created)}): ${reminder.Text ?? ""}`);
		}

		try {
			return await uploadToOwnHaste(`Reminders for ${targetUser.Name}\n\n${lines.join("\n")}`);
		}
		catch {
			return "(link unavailable)";
		}
	}

	static #add (reminder: Reminder) {
		let array = Reminder.data.get(reminder.User_To);
		if (!array) {
			array = [];
			Reminder.data.set(reminder.User_To, array);
		}

		Reminder.available.set(reminder.ID, reminder.User_To);
		array.push(reminder);
		reminder.activateTimeout();
	}

	/**
	 * @param [options.cancelled] If `true`, the reminder will be flagged as "Cancelled"
	 * @param [options.permanent] If `true`, the reminder will also be moved to the history table
	 */
	static async #remove (ID: Reminder["ID"], options: { cancelled?: boolean; permanent?: boolean; } = {}) {
		const { cancelled, permanent } = options;
		if (permanent) {
			const row = await core.Query.getRow<ConstructorData>("selfbot2_core", "Reminder");
			await row.load(ID, true);

			if (row.loaded) {
				const historyRow = await core.Query.getRow<HistoryConstructorData>("selfbot2_core", "Reminder_History");
				historyRow.setValues({
					ID,
					User_From: row.values.User_From,
					User_To: row.values.User_To,
					Channel: row.values.Channel,
					Platform: row.values.Platform,
					Type: row.values.Type,
					Text: row.values.Text,
					Created: row.values.Created,
					Schedule: row.values.Schedule,
					Private_Message: row.values.Private_Message,
					Cancelled: Boolean(cancelled)
				});

				await historyRow.save({ skipLoad: true });
				await row.delete();
			}
		}

		const targetUserID = Reminder.available.get(ID);
		if (!targetUserID) {
			return false;
		}

		const list = Reminder.data.get(targetUserID);
		const index = list?.findIndex(i => i.ID === ID) ?? -1;
		if (!list || index === -1) {
			return false;
		}

		list[index].destroy();
		list.splice(index, 1);
		Reminder.available.delete(ID);

		return true;
	}
}
