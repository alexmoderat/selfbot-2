import { declare } from "../../classes/command.ts";
import { DEFAULT_GIFT_MESSAGE, DEFAULT_SUB_MESSAGE } from "../../chat-modules/sub-announce/index.ts";

/**
 * Sub-Ansage im Chat verwalten (Modul sub-announce), opt-in je Channel, aus sb-v2. "set gift": {user} = Gifter,
 * {receiver} = Empfaenger (ninou2, 11.09.2026).
 */
export default declare({
	Name: "submessage",
	Aliases: ["submsg"],
	Cooldown: 3000,
	Description: "Manages the chat announcement posted on new subs/resubs/gift-subs.",
	Usage: "submessage on | off | set <text with {user}> | set gift <text with {user}=gifter, {receiver}=recipient>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function subMessage (context, sub, ...rest) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		if (!sub) {
			const enabled = (await channel.getDataProperty("subMessage")) === true;
			const message = (await channel.getDataProperty("subMessageText")) || DEFAULT_SUB_MESSAGE;
			const giftMessage = (await channel.getDataProperty("subGiftMessageText")) || DEFAULT_GIFT_MESSAGE;
			return { reply: `@${display}, sub messages are ${(enabled) ? "ON" : "OFF"}. Sub/resub: "${message}" — Gift: "${giftMessage}"` };
		}

		const action = sub.toLowerCase();
		if (action === "on" || action === "off") {
			await channel.setDataProperty("subMessage", action === "on");
			return { reply: `@${display}, sub messages turned ${action.toUpperCase()}.` };
		}

		if (action === "set") {
			if (rest[0]?.toLowerCase() === "gift") {
				const text = rest.slice(1).join(" ").trim();
				if (!text) {
					return { reply: `@${display}, Usage: ${context.invocation} set gift <text with {user}=gifter, {receiver}=recipient>` };
				}
				await channel.setDataProperty("subGiftMessageText", text);
				return { reply: `@${display}, gift sub message updated: "${text}"` };
			}

			const text = rest.join(" ").trim();
			if (!text) {
				return { reply: `@${display}, Usage: ${context.invocation} set <text with {user}>` };
			}
			await channel.setDataProperty("subMessageText", text);
			return { reply: `@${display}, sub message updated: "${text}"` };
		}

		return { reply: `@${display}, Usage: ${context.invocation} on | off | set <text with {user}> | set gift <text>` };
	},
	Dynamic_Description: null
});
