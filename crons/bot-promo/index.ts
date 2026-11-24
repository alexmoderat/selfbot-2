import { defineCron } from "../../classes/cron.ts";
import { buildCommandsUrl } from "../../commands/botcommands/index.ts";

/**
 * Postet alle 6 h (4x am Tag) eine Werbe-Nachricht mit Link zur Command-Liste in Channels mit !botpromo on, aus sb-v2
 * (ninou2, 29.09.2026: "we need exposure now"; Wortlaut ninou2, 01.10.2026). Gleicher Mechanismus wie autostatus:
 * naechster Termin pro Channel (Channel_Data botpromoNext), Cron tickt alle 5 Minuten.
 */
const POST_INTERVAL = 6 * 60 * 60 * 1000;

export const promoText = (url: string | null) => `YOU can use @Alexmoderat bot and it Amazing commands for free W (mod the bot and it will join your channel) , all commands can be found in here : ${url ?? "link temporarily unavailable"}`;

export default defineCron({
	name: "bot-promo",
	expression: "30 */5 * * * *",
	description: "Posts a promo message with a link to the command list every 6h in channels with botpromo on.",
	code: async function botPromo () {
		const platform = sb.Platform.getAsserted("twitch");
		const now = Date.now();
		const due = [];
		for (const channel of sb.Channel.getJoinableForPlatform(platform)) {
			if ((await channel.getDataProperty("botpromo")) !== true) {
				continue;
			}

			const dueAt = await channel.getDataProperty("botpromoNext");
			if (typeof dueAt !== "number") {
				await channel.setDataProperty("botpromoNext", now + POST_INTERVAL);
			}
			else if (now >= dueAt) {
				due.push(channel);
			}
		}

		if (due.length === 0) {
			return;
		}

		const message = promoText(await buildCommandsUrl());
		for (const channel of due) {
			await channel.send(message).catch((e: unknown) => console.warn(`[bot-promo] #${channel.Name}`, e));
			await channel.setDataProperty("botpromoNext", now + POST_INTERVAL);
		}
	}
});
