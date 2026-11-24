import { declare } from "../../classes/command.ts";

/** Account-weiter Schalter: wechselt bei jeder gesendeten Bot-Nachricht die Chat-Namensfarbe (aus sb-v2) */
export default declare({
	Name: "colorcycle",
	Aliases: [],
	Cooldown: 3000,
	Description: "Toggles cycling through chat name colors on every sent message.",
	Usage: "colorcycle <on|off>",
	Flags: ["owner"],
	Params: [],
	Whitelist_Response: null,
	Code: async function colorcycle (context, state) {
		const display = context.displayName;
		const value = state?.toLowerCase();
		if (value !== "on" && value !== "off") {
			return { reply: `@${display}, colorcycle is ${(sb.modules.colorCycler.isEnabled()) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off>` };
		}

		await sb.modules.colorCycler.setEnabled(value === "on");
		return {
			reply: (value === "on")
				? `@${display}, colorcycle enabled — chat color changes on every sent message.`
				: `@${display}, colorcycle disabled.`
		};
	},
	Dynamic_Description: null
});
