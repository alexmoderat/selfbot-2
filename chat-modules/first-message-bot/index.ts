import { defineChatModule } from "../../classes/chat-module.ts";
import { getRule } from "../../utils/network-bot-rules.ts";

// CatQuery-Muster "fm" aus sb-v2 - Schwellen und Begruendungen in utils/network-bot-rules.ts
const RULE = getRule("fm");

export default defineChatModule({
	name: "first-message-bot",
	description: "Bans accounts whose first message appears word for word in 10+ (new accounts: 8+) channels within 10 minutes (bot network pattern, CatQuery thresholds).",
	scope: "global",
	handlers: {
		message: async (context) => await sb.modules.moderation.networkBot.runNetworkBotCheck(context, RULE)
	}
});
