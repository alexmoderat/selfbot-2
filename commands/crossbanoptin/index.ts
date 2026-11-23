import { declare } from "../../classes/command.ts";

/**
 * Opt-in je Channel fuer !crossban, standardmaessig AUS (aus sb-v2). Mod-Recht, damit jedes Mod-Team selbst
 * entscheidet. Ein fremder Ziel-Channel per Argument nur fuer den Bot-Owner (alexmoderat, 22.09.2026).
 */
export default declare({
	Name: "crossbanoptin",
	Aliases: ["cbopt"],
	Cooldown: 3000,
	Description: "Opts a channel in/out of !crossban (network-wide bans get applied there too). Owner: target another channel with \"channel:name\" or a second word.",
	Usage: "crossbanoptin <on|off> [channel:name]",
	Flags: ["mod"],
	Params: [{ name: "channel", type: "string" }],
	Whitelist_Response: null,
	Code: async function crossbanoptin (context, sub, bare) {
		const display = context.displayName;
		const raw = context.params.channel ?? bare;
		const targetName = (raw) ? raw.replace(/^#+/, "").toLowerCase() : context.channel?.Name;
		if (!targetName) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		if (targetName !== context.channel?.Name) {
			const permissions = await context.getUserPermissions();
			if (!permissions.administrator) {
				return { reply: `@${display}, targeting another channel is bot owner only — type it in #${targetName} itself instead.` };
			}
		}

		const channel = sb.Channel.get(targetName, sb.Platform.get("twitch"));
		if (!channel) {
			return { reply: `@${display}, I'm not in #${targetName}.` };
		}

		const value = sub?.toLowerCase();
		if (value !== "on" && value !== "off") {
			const current = await channel.getDataProperty("crossbanOptIn");
			return { reply: `@${display}, crossban opt-in for #${channel.Name} is ${(current) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off> [channel:name]` };
		}

		await channel.setDataProperty("crossbanOptIn", value === "on");
		return { reply: `@${display}, #${channel.Name} is now ${(value === "on") ? "opted in to" : "opted out of"} !crossban.` };
	},
	Dynamic_Description: null
});
