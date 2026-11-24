import { declare } from "../../classes/command.ts";
import { answerQuestion } from "../../utils/ask.ts";
import { replyInChunks } from "../../utils/tracking-format.ts";

/**
 * Frage an eine KI (Google Gemini), wie Supibots $gpt (ninou2, 19.11.2026). Antwort kurz, lange Antworten auf bis zu 3 Nachrichten.
 * Nachfragen mit askc innerhalb von 5 Minuten. Logik in utils/ask.ts.
 */
export default declare({
	Name: "ask",
	Aliases: null,
	Cooldown: 10_000,
	Description: "Asks an AI (Google Gemini) a question and posts a short answer. Follow up within 5 minutes with askc.",
	Usage: "ask <question>",
	Flags: ["cooldown-notice", "no-prefix", "external-input"],
	Params: [],
	Whitelist_Response: null,
	Code: async function ask (context, ...args) {
		const parts = await answerQuestion({
			display: context.displayName,
			userKey: String(context.user.ID),
			question: args.join(" "),
			invocation: `${context.usedPrefix}${context.invocation}`,
			continueChat: false
		});
		return await replyInChunks(context, parts);
	},
	Dynamic_Description: null
});
