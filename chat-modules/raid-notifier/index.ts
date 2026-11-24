import { defineChatModule } from "../../classes/chat-module.ts";
import * as raidNotify from "../../singletons/raid-notify.ts";
import { ANNOUNCER_ID, DEDUP_TTL_MS, DURATION_PATTERN, RAID_PATTERN, RESULT_PATTERN, cleanResultText } from "../../utils/raid-notify.ts";

/**
 * Raid-Event-Ankuendigung (Bot-Konto 883453487, "A Raid Event at Level") -> alle per subraid angemeldeten User
 * anpingen (Zeitpunkte, Texte und Anzahl je Channel im Dashboard unter Raid Notify, siehe singletons/raid-notify.ts),
 * dazu das Ergebnis in Live-Channels weitergeben (ninou2, 20.11.2026). Aus dem Live-Bot.
 */
const RESULT_WAIT_MS = 15_000;

let lastRaid = 0;
let pendingResult: { text: string; seen: Set<number>; } | null = null;

const onResult = (channelId: number, message: string) => {
	if (pendingResult) {
		pendingResult.seen.add(channelId);
		return;
	}

	const current = { text: cleanResultText(message), seen: new Set([channelId]) };
	pendingResult = current;
	setTimeout(() => {
		pendingResult = null;
		void raidNotify.relayResult(current.text, current.seen)
			.then(n => n > 0 && console.log(`[raid-notifier] Ergebnis in ${n} Live-Channel(s) weitergegeben`))
			.catch((e: unknown) => console.warn("[raid-notifier] Ergebnis", e));
	}, RESULT_WAIT_MS);
};

export default defineChatModule({
	name: "raid-notifier",
	description: "Pings subraid subscribers when a raid event starts, and again before it begins.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { user, message, channel } = context;
			if (user.Twitch_ID !== ANNOUNCER_ID) {
				return;
			}
			if (RESULT_PATTERN.test(message)) {
				onResult(channel.ID, message);
				return;
			}
			if (!RAID_PATTERN.test(message)) {
				return;
			}
			if (Date.now() - lastRaid < DEDUP_TTL_MS) {
				return;
			}
			lastRaid = Date.now();

			const subscribers = await raidNotify.getSubscribers();
			if (subscribers.size === 0) {
				return;
			}

			const duration = Number(DURATION_PATTERN.exec(message)?.[1] ?? 0);
			const batches = await raidNotify.runRaid(subscribers, duration);
			console.log(`[raid-notifier] Raid in #${channel.Name} - ${batches} sofortige Nachricht(en), ${subscribers.size} Channel(s)`);
		}
	}
});
