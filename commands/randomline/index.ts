import type { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";
import type { Channel } from "../../classes/channel.ts";
import type { User } from "../../classes/user.ts";
import { randomInt } from "../../utils/command-utils.ts";
import { fetchUserTwitchId } from "./twitch-id.ts";
import * as Rustlog from "./rustlog.ts";

// Supibots commands/randomline: aus dem eigenen Zeilen-Log (selfbot2_chat_line), fuer Channels ohne Zeilen-Log
// ueber Rustlog-kompatible Dienste (eigener justlog, dann IVR). "rq" waehlt nur aus den eigenen Zeilen.

type Line = { success: true; text: string; username: string; date: SupiDate; };
type Failure = { success: false; reply: string; };

const fetchUserRandomLine = async (userData: User, channelData: Channel): Promise<Line | Failure> => {
	const table = channelData.getDatabaseName();
	const count = await core.Query.getRecordset<number | undefined>(rs => rs
		.select("Message_Count AS Count")
		.from("selfbot2_data", "Message_Meta_User_Alias")
		.where("User_Alias = %n", userData.ID)
		.where("Channel = %n", channelData.ID)
		.single()
		.flat("Count")
	);

	if (!count || !userData.Twitch_ID || !await core.Query.isTablePresent("selfbot2_chat_line", table)) {
		return { success: false, reply: "That user has not posted any messages in this channel!" };
	}

	const line = await core.Query.getRecordset<{ Text: string; Posted: SupiDate; } | undefined>(rs => rs
		.select("Text", "Posted")
		.from("selfbot2_chat_line", table)
		.where("Platform_ID = %s", userData.Twitch_ID as string)
		.limit(1)
		.offset(randomInt(1, count) - 1)
		.single()
	);

	// Meta zaehlt auch Nachrichten, die noch nicht geschrieben sind -> Offset kann ins Leere zeigen
	if (!line) {
		return { success: false, reply: "No chat lines found for this user!" };
	}

	return { success: true, text: line.Text, date: line.Posted, username: userData.Name };
};

const fetchChannelRandomLine = async (channelData: Channel): Promise<Line | Failure> => {
	const table = channelData.getDatabaseName();
	const max = (await core.Query.isTablePresent("selfbot2_chat_line", table))
		? await core.Query.getRecordset<number | undefined>(rs => rs.select("MAX(ID) AS Total").from("selfbot2_chat_line", table).single().flat("Total"))
		: undefined;

	if (!max) {
		return { success: false, reply: "This channel does not have enough chat lines saved just yet! Try again in a minute or so." };
	}

	const line = await core.Query.getRecordset<{ Text: string; Posted: SupiDate; Platform_ID: string; } | undefined>(rs => rs
		.select("Text", "Posted", "Platform_ID")
		.from("selfbot2_chat_line", table)
		.where("ID >= %n", randomInt(1, Number(max)))
		.orderBy("ID ASC")
		.limit(1)
		.single()
	);

	if (!line) {
		return { success: false, reply: "No chat lines found for this user!" };
	}

	const user = await sb.User.getByTwitchId(line.Platform_ID);
	return { success: true, text: line.Text, date: line.Posted, username: user?.Name ?? `(${line.Platform_ID})` };
};

export default declare({
	Name: "randomline",
	Aliases: ["rl", "rq"],
	Cooldown: 15000,
	Description: "Fetches a random line from the current channel. If a user is specified, fetches a random line from that user only. \"rq\" only chooses from your own lines.",
	Usage: "randomline [user] [textOnly:true] [userID:id]",
	Flags: ["block", "external-input", "opt-out", "pipe"],
	Params: [
		{ name: "textOnly", type: "boolean" },
		{ name: "userID", type: "string" }
	],
	Whitelist_Response: null,
	Code: async function randomLine (context, user) {
		const channel = context.channel;
		if (!channel) {
			return { success: false, reply: "This command cannot be used in private messages!" };
		}

		const target = (context.invocation === "rq") ? context.user.Name : user;
		let result: Line | Failure;

		if (!channel.Logging.has("Lines")) {
			const channelID = channel.Specific_ID;
			if (!channelID || !await Rustlog.isChannelSupported(channelID)) {
				return {
					success: false,
					reply: "Random lines are not available in this channel! The logger (logchannel add) or the IVR Rustlog service has to track it first."
				};
			}

			if (target) {
				const userID = await fetchUserTwitchId(target);
				if (!userID) {
					return { success: false, reply: `That user does not exist!` };
				}

				result = await Rustlog.fetchRandomUserLine(channelID, userID);
			}
			else if (context.params.userID) {
				result = await Rustlog.fetchRandomUserLine(channelID, context.params.userID);
			}
			else {
				result = await Rustlog.fetchRandomChannelLine(channelID);
			}
		}
		else if (target) {
			const targetUser = await sb.User.get(target);
			if (!targetUser) {
				return { success: false, reply: "I have not seen that user before, so you cannot check their random lines!" };
			}
			else if (context.params.userID) {
				return { success: false, reply: "Cannot fetch logs by user ID in this channel!" };
			}

			result = await fetchUserRandomLine(targetUser, channel);
		}
		else {
			result = await fetchChannelRandomLine(channel);
		}

		if (!result.success) {
			return result;
		}
		else if (context.params.textOnly) {
			return { success: true, reply: result.text };
		}

		return { success: true, reply: `(${core.Utils.timeDelta(result.date)}) ${result.username}: ${result.text}` };
	},
	Dynamic_Description: (prefix) => [
		"Fetches a random chat line from the current channel. If you specify a user, the line will be from that user only.",
		"",
		`<code>${prefix}rl</code> - random message from anyone, "(time ago) (username): (message)"`,
		`<code>${prefix}rl (user)</code> - random message from that user only`,
		`<code>${prefix}rq</code> - random message from yourself only`,
		`<code>${prefix}rl (user) textOnly:true</code> - only the message`,
		`<code>${prefix}rl userID:(user id)</code> - by user ID (channels logged by an external service only)`
	]
});
