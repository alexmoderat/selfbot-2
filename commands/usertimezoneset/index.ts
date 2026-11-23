import { declare, isResultFailure } from "../../classes/command.ts";
import { detectTimezone } from "../../utils/timezones.ts";

/**
 * Eigene Zeitzone speichern, damit !time ohne Eingabe funktioniert (ninou2, 03.11.2026: "!UserTimeZoneSet !uts",
 * "!uts set UTC+1", "then when i type !time", "without adding anything"). Anders als !set location nennt das keinen Ort.
 * Feste Versaetze wechseln nicht mit der Sommerzeit: CET bleibt UTC+1.
 */
const REMOVE_WORDS: ReadonlySet<string> = new Set(["unset", "delete", "remove"]);

export default declare({
	Name: "usertimezoneset",
	Aliases: ["uts"],
	Cooldown: 3000,
	Description: "Saves your timezone, so that the time command works without adding anything. \"set UTC+1\" or \"set CET\" saves it, \"unset\" removes it, nothing shows the current one.",
	Usage: "usertimezoneset [set <timezone> | unset]",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: async function usertimezoneset (context, action, ...rest) {
		const low = action?.toLowerCase();
		const saved = await context.user.getDataProperty("timezone");
		if (!low) {
			return { reply: (saved) ? `Your timezone is set to ${saved}.` : `You have not set a timezone yet. Example: ${context.usedPrefix}uts set UTC+1` };
		}
		else if (REMOVE_WORDS.has(low)) {
			if (!saved) {
				return { success: false, reply: "You have not set a timezone yet." };
			}

			await context.user.setDataProperty("timezone", null);
			return { reply: "Your timezone has been removed." };
		}

		const input = ((low === "set") ? rest : [action, ...rest]).join(" ").trim();
		const zone = (input) ? detectTimezone(input) : null;
		if (!zone) {
			return { success: false, reply: `That's not a timezone I know. Example: ${context.usedPrefix}uts set UTC+1 or ${context.usedPrefix}uts set CET` };
		}
		else if (isResultFailure(zone)) {
			return zone;
		}

		const value = input.toUpperCase();
		await context.user.setDataProperty("timezone", value);
		return { reply: `Your timezone is now ${value}, it's ${zone.date} for you right now.` };
	},
	Dynamic_Description: null
});
