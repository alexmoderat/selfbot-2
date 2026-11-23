import type { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";

// Supibots commands/firstseen: erste Nachricht ueber alle Channels laut Message_Meta_User_Alias
export default declare({
	Name: "firstseen",
	Aliases: ["fs"],
	Cooldown: 10000,
	Description: "For a given user, this command tells you when they were first seen in chat - based on chat logs, so it might not be 100% accurate.",
	Usage: "firstseen [user]",
	Flags: ["block", "mention", "opt-out", "pipe"],
	Params: [],
	Whitelist_Response: null,
	Code: async function firstSeen (context, user) {
		const userData = (user) ? await sb.User.get(user) : context.user;
		if (!userData) {
			return { success: false, reply: `Provided user does not exist!` };
		}

		// Fehlende erste Nachrichten aus den Log-Tabellen nachtragen (wie Supibot)
		const missing = await core.Query.getRecordset<number[]>(rs => rs
			.select("Channel")
			.from("selfbot2_data", "Message_Meta_User_Alias")
			.where("User_Alias = %n", userData.ID)
			.where("First_Message_Posted IS NULL")
			.flat("Channel")
		);

		if (missing.length > 0 && userData.Twitch_ID) {
			await Promise.all(missing.map(async (channelId) => {
				const channelData = sb.Channel.get(channelId);
				if (!channelData || !await core.Query.isTablePresent("selfbot2_chat_line", channelData.getDatabaseName())) {
					return;
				}

				const message = await core.Query.getRecordset<{ Text: string; Posted: SupiDate; } | undefined>(rs => rs
					.select("Text", "Posted")
					.from("selfbot2_chat_line", channelData.getDatabaseName())
					.where("Platform_ID = %s", userData.Twitch_ID as string)
					.orderBy("ID ASC")
					.limit(1)
					.single()
				);
				if (!message) {
					return;
				}

				const row = await core.Query.getRow("selfbot2_data", "Message_Meta_User_Alias");
				await row.load({ User_Alias: userData.ID, Channel: channelData.ID }, true);
				if (row.loaded) {
					row.setValues({ First_Message_Text: message.Text, First_Message_Posted: message.Posted });
					await row.save({ skipLoad: true });
				}
			}));
		}

		type DataRow = { Channel: number; Date: SupiDate; Message: string; };
		const data = await core.Query.getRecordset<DataRow | undefined>(rs => rs
			.select("Channel", "First_Message_Posted AS Date", "First_Message_Text AS Message")
			.from("selfbot2_data", "Message_Meta_User_Alias")
			.where("User_Alias = %n", userData.ID)
			.where("First_Message_Posted IS NOT NULL")
			.orderBy("First_Message_Posted ASC")
			.limit(1)
			.single()
		);

		if (!data) {
			return {
				success: true,
				reply: `I recognize that user, but they have never said anything in chat. I first spotted them ${core.Utils.timeDelta(userData.Started_Using)}.`
			};
		}

		const channelData = sb.Channel.get(data.Channel);
		const who = (userData === context.user) ? "you" : "that user";
		const belongsTo = (userData === context.user) ? "your" : "their";
		return {
			success: true,
			reply: `I first saw ${who} in chat ${core.Utils.timeDelta(data.Date)}, (${channelData?.getFullName() ?? "unknown channel"}) ${belongsTo} message: ${data.Message}`
		};
	},
	Dynamic_Description: (prefix) => [
		"Posts your (or someone else's) first ever chat line across all channels the bot is active in, according to its data.",
		"",
		`<code>${prefix}firstseen</code> / <code>${prefix}fs (user)</code>`
	]
});
