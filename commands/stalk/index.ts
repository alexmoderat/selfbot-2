import type { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";
import { ivrUserDataSchema } from "../../utils/schemas.ts";

// Supibots commands/stalk (ninou2, 07.11.2026: "for command like staking ... use the same command as spBot").
// Supibots Banphrase-Pruefung der Teilantworten gibt es hier nicht (Block 2), daher eine einfache Antwort.
// Datenbasis sind die Channels dieses Bots - Supibot sitzt in mehr Channels und sieht Leute daher oft spaeter.
const omittedBanReasons = new Set(["TOS_TEMPORARY", "TOS_INDEFINITE"]);

export default declare({
	Name: "stalk",
	Aliases: null,
	Cooldown: 5000,
	Description: "For a given user, attempts to find the message they last sent in chat, plus the channel and time when they posted it.",
	Usage: "stalk <user>",
	Flags: ["block", "external-input", "mention", "opt-out", "pipe"],
	Params: [],
	Whitelist_Response: null,
	Code: async function stalk (context, user) {
		if (!user) {
			const emote = await context.getBestAvailableEmote(["forsen1"], "👀");
			return { success: false, reply: `${emote} I'm watching you... (no user provided!)` };
		}

		const targetUser = await sb.User.get(user);
		if (!targetUser) {
			return { success: false, reply: "User not found in the database!" };
		}
		else if (targetUser.ID === context.user.ID && context.channel) {
			const emote = await context.getBestAvailableEmote(["forsen1"], "👀");
			return { success: false, reply: `${emote} You're right here ${emote}` };
		}
		else if (targetUser.Name === context.platform.selfName) {
			const emote = await context.getBestAvailableEmote(["MrDestructoid"], "🤖");
			return { success: false, reply: `${emote} I'm right here ${emote}` };
		}

		type StalkData = { Text: string; Date: SupiDate; ChannelID: number; };
		const stalkData = await core.Query.getRecordset<StalkData | undefined>(rs => rs
			.select("Last_Message_Text AS Text", "Last_Message_Posted AS Date", "Channel AS ChannelID")
			.from("selfbot2_data", "Message_Meta_User_Alias")
			.where("User_Alias = %n", targetUser.ID)
			.orderBy("Last_Message_Posted DESC")
			.limit(1)
			.single()
		);

		if (!stalkData) {
			return {
				reply: `That user is in the database, but never showed up in chat. They were first spotted ${core.Utils.timeDelta(targetUser.Started_Using)}.`
			};
		}

		const stalkChannelData = sb.Channel.get(stalkData.ChannelID);
		if (!stalkChannelData) {
			return { success: false, reply: "That user's last message was in a channel I'm no longer in." };
		}

		// Supibot: gesperrte Twitch-Accounts (TOS) in Twitch-Channels nicht stalken, schuetzt den Bot vor Bans
		if (targetUser.Twitch_ID && context.channel) {
			const response = await core.Got.get("IVR")({
				url: "v2/twitch/user",
				searchParams: { id: targetUser.Twitch_ID }
			});

			const userInfo = ivrUserDataSchema.safeParse(response.body).data?.at(0);
			if (userInfo && userInfo.banned && omittedBanReasons.has(userInfo.banReason)) {
				return { success: false, reply: "You cannot stalk that user as they're currently banned on Twitch!" };
			}
		}

		const who = (context.user === targetUser) ? "You were" : "That user was";
		return {
			reply: `${who} last seen in chat ${core.Utils.timeDelta(stalkData.Date)} (${stalkChannelData.getFullName()}) Last message: ${stalkData.Text}`
		};
	},
	Dynamic_Description: null
});
