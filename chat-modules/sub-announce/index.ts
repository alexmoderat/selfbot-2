import { defineChatModule } from "../../classes/chat-module.ts";

/**
 * Sub-/Resub-/Gift-Ansage, opt-in je Channel (submessage on), aus sb-v2 (ninou2, 13.08./11.09.2026). Beim Gift ist
 * {user} der Gifter und {receiver} (auch {reciever}) der Empfaenger.
 */
export const DEFAULT_SUB_MESSAGE = "@{user}, thanks for the sub!";
export const DEFAULT_GIFT_MESSAGE = "@{user}, thank you for gifting a sub to @{receiver}!";

export const formatSubText = (template: string, user: string) => template.replaceAll("{user}", user);
export const formatGiftText = (template: string, gifter: string, receiver: string) => template
	.replaceAll("{user}", gifter)
	.replaceAll(/\{reciever\}/gi, receiver)
	.replaceAll(/\{receiver\}/gi, receiver);

export default defineChatModule({
	name: "sub-announce",
	description: "Posts an announcement for new subs, resubs and gift subs (opt-in via submessage).",
	scope: "global",
	handlers: {
		usernotice: async (context) => {
			const { channel, msgId, tags } = context;
			if (msgId !== "sub" && msgId !== "resub" && msgId !== "subgift") {
				return;
			}
			if ((await channel.getDataProperty("subMessage")) !== true) {
				return;
			}

			const name = String(tags["display-name"] ?? "") || String(tags.login ?? "");
			let text;
			if (msgId === "subgift") {
				const receiver = String(tags["msg-param-recipient-display-name"] ?? "") || String(tags["msg-param-recipient-user-name"] ?? "") || name;
				text = formatGiftText((await channel.getDataProperty("subGiftMessageText")) || DEFAULT_GIFT_MESSAGE, name, receiver);
			}
			else {
				text = formatSubText((await channel.getDataProperty("subMessageText")) || DEFAULT_SUB_MESSAGE, name);
			}

			await channel.send(text);
			console.log(`[sub-announce] Ansage (${msgId}) fuer ${name} in #${channel.Name}`);
		}
	}
});
