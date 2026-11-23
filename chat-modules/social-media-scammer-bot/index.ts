import { defineChatModule } from "../../classes/chat-module.ts";
import { getRule } from "../../utils/network-bot-rules.ts";

// CatQuery-Muster "sm" aus sb-v2 - Schwellen und Begruendungen in utils/network-bot-rules.ts
const RULE = getRule("sm");

export default defineChatModule({
	name: "social-media-scammer-bot",
	description: "Bans accounts whose follower-growth/social-media first message appears in 3+ (new accounts: 2+) channels within 10 minutes.",
	scope: "global",
	handlers: {
		message: async (context) => await sb.modules.moderation.networkBot.runNetworkBotCheck(context, RULE)
	}
});
