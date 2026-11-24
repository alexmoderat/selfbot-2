import { declare } from "../../classes/command.ts";
import { answerQuestion } from "../../utils/ask.ts";
import { replyInChunks } from "../../utils/tracking-format.ts";

/**
 * Gespraech zu ask fortsetzen (ninou2, 20.11.2026: "!askcontinue !askc, continue the conversation ... from the last 5min, after 5min
 * !askc will reset"). Innerhalb von 5 Minuten nach der letzten Frage desselben Users kennt die KI den Verlauf; danach beginnt neu.
 */
export default declare({
	Name: "askcontinue",
	Aliases: ["askc"],
	Cooldown: 10_000,
	Description: "Continues your last ask conversation if your last question was at most 5 minutes ago, otherwise starts a fresh one.",
	Usage: "askc <question>",
	Flags: ["cooldown-notice", "no-prefix", "external-input"],
	Params: [],
	Whitelist_Response: null,
	Code: async function askcontinue (context, ...args) {
		const parts = await answerQuestion({
			display: context.displayName,
			userKey: String(context.user.ID),
			question: args.join(" "),
			invocation: `${context.usedPrefix}${context.invocation}`,
			continueChat: true
		});
		return await replyInChunks(context, parts);
	},
	Dynamic_Description: null
});
