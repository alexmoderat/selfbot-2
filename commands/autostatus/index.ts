import { declare } from "../../classes/command.ts";
import { formatDuration, parseDurationText } from "../../utils/duration.ts";

/**
 * Periodischer Status-Post (Cron autostatus) alle 8 h fuer diesen Channel an/aus, aus sb-v2. "delay <dauer>" verschiebt
 * nur den naechsten Post einmalig (z. B. "3h", "14h24m"), danach gilt wieder der 8-h-Rhythmus.
 */
export default declare({
	Name: "autostatus",
	Aliases: [],
	Cooldown: 3000,
	Description: "Toggles the automatic status message every 8h in this channel; delay postpones just the next one.",
	Usage: "autostatus <on|off> | autostatus delay <duration> (e.g. 3h, 14h24m)",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function autostatus (context, ...args) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const sub = args[0]?.toLowerCase();
		if (sub === "delay") {
			const ms = parseDurationText(args.slice(1).join(""));
			if (!ms) {
				return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} delay <duration> (e.g. 3h, 14h24m)` };
			}

			await channel.setDataProperty("autostatusNext", Date.now() + ms);
			return { reply: `@${display}, next autostatus post in #${channel.Name} delayed by ${formatDuration(ms)} — falls back to the normal 8h cadence after that.` };
		}
		else if (sub !== "on" && sub !== "off") {
			const current = await channel.getDataProperty("autostatus");
			return { reply: `@${display}, autostatus in #${channel.Name} is ${(current) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off|delay <duration>>` };
		}

		await channel.setDataProperty("autostatus", sub === "on");
		if (sub === "off") {
			await channel.setDataProperty("autostatusNext", null);
		}

		return { reply: `@${display}, autostatus for #${channel.Name} ${(sub === "on") ? "enabled" : "disabled"} — next post within 8h.` };
	},
	Dynamic_Description: null
});
