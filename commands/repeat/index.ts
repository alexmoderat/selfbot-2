import { setTimeout as sleep } from "node:timers/promises";
import { declare } from "../../classes/command.ts";

/**
 * Text mehrfach hintereinander senden, aus sb-v2 (ninou2 sah das bei drapsnatt, 22.09.2026). Zwei Twitch-Bremsen:
 *  - Duplicate-Schutz: Twitch verwirft eine Nachricht, die exakt der letzten gleicht -> jede Wiederholung bekommt
 *    eine wachsende Zahl unsichtbarer Zero-Width-Spaces
 *  - Sende-Rate: Mods 100 Nachrichten/30 s -> 400 ms Pause (alexmoderat, 22.09.2026)
 * Hartes Limit 20 - reines Spam-Tool. Mod statt Owner (alexmoderat, 10.10.2026: "mach mal mod ich will nicht jeden
 * admin geben").
 */
const MAX_COUNT = 20;
const SEND_DELAY = 400;
const ZWS = "​";

export default declare({
	Name: "repeat",
	Aliases: ["rm"],
	Cooldown: 3000,
	Description: `Sends a text N times in a row (max ${MAX_COUNT}) — spam tool, not a moderation feature.`,
	Usage: "repeat <count> <text...>",
	// Ohne cooldown-notice verschwindet ein zu frueher Retry kommentarlos
	Flags: ["mod", "cooldown-notice"],
	Params: [],
	Whitelist_Response: null,
	Code: async function repeat (context, countRaw, ...words) {
		const display = context.displayName;
		const count = Number(countRaw);
		const text = words.join(" ").trim();
		if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT || !text) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <count 1-${MAX_COUNT}> <text...>` };
		}

		for (let i = 0; i < count; i++) {
			if (i > 0) {
				await sleep(SEND_DELAY);
			}

			await context.sendIntermediateMessage(`${text} ${ZWS.repeat(i + 1)}`);
		}

		return { reply: null };
	},
	Dynamic_Description: null
});
