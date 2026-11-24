import { defineCron } from "../../classes/cron.ts";
import * as timers from "../../singletons/timers.ts";
import { resolveVariables } from "../../utils/variables.ts";
import { isTimerDue, withGroupLastSent } from "../../utils/timers.ts";

/**
 * Sendet faellige Timer (commands/timer). Tickt jede Sekunde, damit auch kurze Intervalle (addtimer interval:1s, nur wenn in der
 * Config erlaubt) puenktlich kommen; die Timerliste liegt im Speicher, Live-Status kommt aus dem Plattformzustand (kein Netz).
 */
export default defineCron({
	name: "timers",
	expression: "* * * * * *",
	description: "Posts the per-channel timer messages when they are due.",
	code: async function sendTimers () {
		const enabled = await timers.listEnabled();
		if (enabled.length === 0) {
			return;
		}

		const now = Date.now();
		const liveCache = new Map<number, boolean | null>();
		const isLive = async (channelId: number) => {
			if (!liveCache.has(channelId)) {
				const channel = sb.Channel.get(channelId);
				liveCache.set(channelId, (channel) ? await channel.isLive().catch(() => null) : null);
			}

			return liveCache.get(channelId) ?? null;
		};

		for (const raw of enabled) {
			const channel = sb.Channel.get(raw.Channel);
			if (!channel?.writable) {
				continue;
			}

			const timer = withGroupLastSent(raw, enabled);
			const live = (timer.Online_Only || timer.Offline_Only) ? await isLive(channel.ID) : null;
			const otherLive = (timer.Live_Channel) ? await isLive(timer.Live_Channel) : null;
			if (!isTimerDue(timer, live, now, otherLive)) {
				continue;
			}

			// Erst markieren, dann senden: ein Sendefehler soll nicht jede Sekunde neu feuern
			await timers.markSent(raw, now);
			for (const other of enabled) {
				if (raw.Sync_Group && other.Sync_Group === raw.Sync_Group) {
					other.Last_Sent = now;
				}
			}
			// Variablen wie bei Custom Commands ({bot_*}, {live_*}, {si_*} ...); bei einem Fehler geht der Rohtext raus
			const text = await resolveVariables(raw.Message.replaceAll(/\{channel\}/gi, channel.Name), [], { channel: channel.Name, twitchId: channel.Specific_ID })
				.catch((e: unknown) => {
					console.warn(`[timers] Variablen in #${channel.Name} nicht aufloesbar`, e);
					return raw.Message;
				});
			if (!text.trim()) {
				continue;
			}

			await channel.send(text).catch((e: unknown) => console.warn(`[timers] #${channel.Name} ${raw.UUID.slice(0, 8)}`, e));
		}
	}
});
