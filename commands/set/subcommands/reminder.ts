import type { SupiDate } from "supi-core";
import type { IdSubcommand } from "./types.ts";

type ReminderRow = { User_From: number | null; User_To: number; Schedule: SupiDate | null; };

export default {
	name: "reminder",
	aliases: ["remind", "reminders"],
	parameter: "ID",
	description: "Unsets an active reminder either set by you, or for you. You can use the <code>from:(user)</code> parameter to quickly unset all timed reminders set for you by a given user.",
	flags: {
		pipe: true
	},
	getLastID: (context) => core.Query.getRecordset<number | null>(rs => rs
		.select("ID")
		.from("selfbot2_core", "Reminder")
		.where("User_From = %n", context.user.ID)
		.orderBy("ID DESC")
		.limit(1)
		.single()
		.flat("ID")
	),
	unset: async (context, ID) => {
		const row = await core.Query.getRow<ReminderRow>("selfbot2_core", "Reminder");
		await row.load(ID, true);

		if (!row.loaded) {
			const historyRow = await core.Query.getRow("selfbot2_core", "Reminder_History");
			await historyRow.load(ID, true);
			return {
				success: false,
				reply: (historyRow.loaded) ? "That reminder is already deactivated!" : "There is no reminder with such ID!"
			};
		}
		else if (row.values.User_From !== context.user.ID && row.values.User_To !== context.user.ID) {
			return {
				success: false,
				reply: "That reminder was not created by you or set for you!"
			};
		}
		else if (context.channel?.ID && !row.values.Schedule && row.values.User_To === context.user.ID) {
			return {
				success: false,
				reply: "Good job, trying to unset a reminder that just fired PepeLaugh"
			};
		}

		const reminder = sb.Reminder.get(ID);
		if (!reminder) {
			return {
				success: false,
				reply: `Can't unset this reminder - it exists in the database, but is not loaded! (ID ${ID})`
			};
		}

		await reminder.deactivate(true, true);
		return {
			reply: `Reminder ID ${ID} unset successfully.`
		};
	},
	userSpecificUnset: async (context, from) => {
		const authorUserData = await sb.User.get(from);
		if (!authorUserData) {
			return {
				success: false,
				reply: `No such user exists!`
			};
		}

		const reminderIDs = await core.Query.getRecordset<number[]>(rs => rs
			.select("ID")
			.from("selfbot2_core", "Reminder")
			.where("Schedule IS NOT NULL")
			.where("User_From = %n", authorUserData.ID)
			.where("User_To = %n", context.user.ID)
			.flat("ID")
		);

		if (reminderIDs.length === 0) {
			return {
				success: false,
				reply: `You have no active timed reminders pending from that user!`
			};
		}

		const promises = [];
		for (const reminderID of reminderIDs) {
			const reminder = sb.Reminder.get(reminderID);
			if (reminder) {
				promises.push(reminder.deactivate(true, true));
			}
		}

		await Promise.all(promises);
		return {
			reply: `Successfully unset ${promises.length} timed reminders from that user.`
		};
	}
} satisfies IdSubcommand;
