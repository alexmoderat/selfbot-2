import { declare } from "../../classes/command.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { DEFAULT_FOLLOW_MESSAGE } from "../../chat-modules/follow-announce/index.ts";

/** Follow-Ansage im Chat verwalten (Modul follow-announce), opt-in je Channel, aus sb-v2 */
export default declare({
	Name: "followmessage",
	Aliases: ["followmsg"],
	Cooldown: 3000,
	Description: "Manages the chat announcement posted on new follows.",
	Usage: "followmessage on | off | set <text with {user}>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function followMessage (context, sub, ...rest) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		if (!sub) {
			const enabled = (await channel.getDataProperty("followMessage")) === true;
			const message = (await channel.getDataProperty("followMessageText")) || DEFAULT_FOLLOW_MESSAGE;
			return { reply: `@${display}, follow messages are ${(enabled) ? "ON" : "OFF"}. Current text: "${message}"` };
		}

		const action = sub.toLowerCase();
		if (action === "on" || action === "off") {
			await channel.setDataProperty("followMessage", action === "on");
			if (action === "on") {
				await (context.platform as TwitchPlatform).subscribeFollows(channel).catch(() => false);
			}
			return { reply: `@${display}, follow messages turned ${action.toUpperCase()}.` };
		}

		if (action === "set") {
			const text = rest.join(" ").trim();
			if (!text) {
				return { reply: `@${display}, Usage: ${context.invocation} set <text with {user}>` };
			}
			await channel.setDataProperty("followMessageText", text);
			return { reply: `@${display}, follow message updated: "${text}"` };
		}

		return { reply: `@${display}, Usage: ${context.invocation} on | off | set <text with {user}>` };
	},
	Dynamic_Description: null
});
