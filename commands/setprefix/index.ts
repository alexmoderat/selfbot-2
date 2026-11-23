import { declare } from "../../classes/command.ts";
import { prefixProblem } from "../../utils/invocation.ts";

/**
 * Eigenen Prefix pro Channel setzen oder zuruecksetzen, aus sb-v2 (Channel_Data prefix, wirkt sofort). Darf der Channel-Besitzer
 * fuer den eigenen Channel (ninou2, 03.11.2026: "make a command that let the owner [of the] channel set the prefix"), hoechstens 3 Zeichen,
 * channel:name bleibt den Bot-Administratoren vorbehalten.
 */
export default declare({
	Name: "setprefix",
	Aliases: [],
	Cooldown: 3000,
	Description: "Set or reset your channel's own command prefix, any word or symbol up to 3 characters. Only the channel owner can do this.",
	Usage: "setprefix <prefix|reset> [channel:name]",
	// Zuruecksetzen nur nach zweiter Bestaetigung (ninou2, 06.10.2026)
	Flags: ["mod", "confirm"],
	Params: [{ name: "channel", type: "string" }],
	Whitelist_Response: null,
	Code: async function setprefix (context, ...words) {
		const display = context.displayName;
		const permissions = await context.getUserPermissions();
		if (!permissions.administrator && (!permissions.channelOwner || context.params.channel)) {
			return { reply: `@${display}, only the owner of this channel can change its prefix.` };
		}

		const fallback = sb.Command.prefix;
		const newPrefix = words.join(" ").trim().toLowerCase();
		if (!newPrefix) {
			return {
				reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <prefix|reset> [channel:name] — e.g. "!" makes "!remind" work. "${context.usedPrefix}${context.invocation} reset" restores the default.`
			};
		}

		const channelName = (context.params.channel ?? context.channel?.Name ?? "").replace(/^#+/, "").toLowerCase();
		const channel = sb.Channel.get(channelName, sb.Platform.getAsserted("twitch"));
		if (!channel) {
			return { reply: `@${display}, I'm not in #${channelName || "?"}.` };
		}

		if (newPrefix === "reset") {
			await channel.setDataProperty("prefix", null);
			return { reply: `@${display}, prefix in #${channel.Name} reset to default (${fallback}).` };
		}
		else if (newPrefix === fallback.toLowerCase()) {
			return { reply: `@${display}, "${newPrefix}" is already the default prefix — no custom one needed.` };
		}

		const problem = prefixProblem(newPrefix);
		if (problem) {
			return { reply: `@${display}, that prefix doesn't work: ${problem}.` };
		}

		await channel.setDataProperty("prefix", newPrefix);
		const example = (/^[\p{L}\p{N}]+$/u.test(newPrefix)) ? `${newPrefix} ping` : `${newPrefix}ping`;
		return { reply: `@${display}, prefix in #${channel.Name} set to "${newPrefix}", for example: ${example}. "${fallback} ping" keeps working too.` };
	},
	Dynamic_Description: null
});
