import { declare } from "../../classes/command.ts";
import { formatUsage } from "../../utils/command-listing.ts";

/**
 * Erklaert einen Command direkt im Chat: Name, Aliase, Beschreibung und Aufruf (aus sb-v2).
 * ninou2, 06.10.2026: "you create a command that post the explanation in the chat, exemple : !how tc"
 */
const MAX_LENGTH = 400;

export default declare({
	Name: "how",
	Aliases: null,
	Cooldown: 3000,
	Description: "Explains a command in chat: aliases, what it does and how to call it.",
	Usage: "how <command>",
	// Mit "!" aufrufbar, wie !bio und !title
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: function how (context, nameRaw) {
		const name = (nameRaw ?? "").toLowerCase().replace(/^[!#]+/, "");
		const command = sb.Command.get(name);
		if (!command) {
			return { reply: `@${context.displayName}, no command "${name}".` };
		}

		const info = command.toListed();
		const aliases = (info.Aliases.length > 0) ? ` (aliases: ${info.Aliases.map(i => `!${i}`).join(", ")})` : "";
		const usage = formatUsage(info, sb.Command.prefix);
		const usageText = (usage) ? ` Usage: ${usage}.` : "";
		const description = (info.Description ?? "").replace(/\s+/g, " ").trim();

		const text = `!${info.Name}${aliases}: ${description}${usageText}`.trim();
		const short = (text.length > MAX_LENGTH) ? `${text.slice(0, MAX_LENGTH - 3)}...` : text;
		return { reply: `@${context.displayName}, ${short}` };
	},
	Dynamic_Description: null
});
