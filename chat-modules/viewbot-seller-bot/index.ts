import { defineChatModule } from "../../classes/chat-module.ts";
import { getRule } from "../../utils/network-bot-rules.ts";

// CatQuery-Muster "vb" aus sb-v2 - Schwellen und Begruendungen in utils/network-bot-rules.ts
const RULE = getRule("vb");

export default defineChatModule({
	name: "viewbot-seller-bot",
	description: "Bans accounts whose first message with a viewbot domain appears in 3+ (new accounts: 2+) channels within 10 minutes.",
	scope: "global",
	handlers: {
		message: async (context) => await sb.modules.moderation.networkBot.runNetworkBotCheck(context, RULE)
	}
});
