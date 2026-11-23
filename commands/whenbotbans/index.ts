import { declare } from "../../classes/command.ts";

/**
 * Datum des N-ten Bot-Banns, im Channel oder ueber alle Channels (ninou2, 28.10.2026: "switch it to !whenBotBans !wbb",
 * damit !botbans seine gewohnten Zahlen behaelt). Nummeriert nach dem Ban-Log, nicht nach dem !botbans-Zaehler.
 */
export default declare({
	Name: "whenbotbans",
	Aliases: ["wbb"],
	Cooldown: 3000,
	Description: "When did the bot make its N-th ban in this channel (or globally)?",
	Usage: "whenbotbans <number> | whenbotbans global <number>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function whenBotBans (context, ...args) {
		const channel = context.channel;
		const display = context.displayName;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const reply = await sb.modules.moderation.actions.answerNthBotBan(args, channel.Name, display);
		return { reply: reply ?? `@${display}, Usage: ${context.usedPrefix}${context.invocation} <number> | ${context.invocation} global <number>` };
	},
	Dynamic_Description: null
});
