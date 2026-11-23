import { defineCron } from "../../classes/cron.ts";
import { MIN_STREAM_SECONDS } from "../../utils/streamer-streak.ts";

/**
 * Zeichnet alle 5 Minuten auf, welche Channels live sind, aus sb-v2s crons/streamer-streak (ninou2, 29.09.2026:
 * "track streamers streak streaming"; alexmoderat: "es soll ab jetzt zählen"). Pro Live-Channel:
 *  - Streaming-Tag (!streamerstreak, !daysstreamed), Start/zuletzt-live (!lastlive)
 *  - 5 Minuten Live-Sekunden (!hoursstreamed) - ein Tick statt Start/Ende-Buchhaltung, ueberlebt Neustarts
 *  - dieselben Sekunden nach Kategorie (!hoursstreamedcategories)
 * Neben den eigenen Channels die Extra-Liste (!streaktrack): "Get Streams" braucht nur die Broadcaster-ID, kein
 * Join/Mod, alles in denselben 100er-Batch. Kategorie aus derselben Antwort (sb-v2 nahm stream-status' Stand und
 * hatte fuer Extra-Channels deshalb immer "no category"); Rueckfall auf den Stand aus stream-status.
 */
const CHECK_EVERY = 5 * 60;

/**
 * Was ein Tick fuer einen Live-Stream bucht: null = noch unter 5 Minuten, nichts schreiben. Beim ersten gezaehlten
 * Tick wurde der vorige (unter 5 Minuten) uebersprungen - dessen Sekunden und ggf. dessen UTC-Tag (Stream ueber
 * 00:00 UTC) werden nachgeholt, damit fuer echte Streams nichts verloren geht.
 */
export const planStreamTick = (startedAtIso: string, now: Date): { seconds: number; days: string[]; } | null => {
	const elapsed = Math.floor((now.getTime() - new Date(startedAtIso).getTime()) / 1000);
	if (!Number.isFinite(elapsed) || elapsed < MIN_STREAM_SECONDS) {
		return null;
	}

	const today = now.toISOString().slice(0, 10);
	if (elapsed >= MIN_STREAM_SECONDS + CHECK_EVERY) {
		return { seconds: CHECK_EVERY, days: [today] };
	}

	const skippedDay = new Date(now.getTime() - CHECK_EVERY * 1000).toISOString().slice(0, 10);
	const days = (skippedDay !== today) ? [skippedDay, today] : [today];
	return { seconds: elapsed, days };
};

export default defineCron({
	name: "streamer-streak",
	expression: "45 */5 * * * *",
	description: "Records which channels are live each day (for streamerstreak, hoursstreamed, lastlive).",
	code: async function streamerStreak () {
		const platform = sb.Platform.getAsserted("twitch");
		const joined = sb.Channel.getJoinableForPlatform(platform);

		const idToName = new Map<string, string>();
		for (const channel of joined) {
			if (channel.Specific_ID) {
				idToName.set(channel.Specific_ID, channel.Name);
			}
		}

		const extra = await sb.modules.streamTracking.streamData.listExtraChannels().catch((e: unknown) => {
			console.warn("[streamer-streak] Extra-Liste nicht ladbar", e);
			return [];
		});
		for (const entry of extra) {
			idToName.set(entry.userId, entry.channel);
		}

		if (idToName.size === 0) {
			return;
		}

		const live = await sb.modules.streamTracking.streamData.fetchLiveStreams([...idToName.keys()]);
		for (const [id, stream] of live) {
			const name = idToName.get(id);
			if (!name) {
				continue;
			}

			const plan = planStreamTick(stream.startedAt, new Date());
			if (!plan) {
				continue;
			}

			try {
				for (const day of plan.days) {
					await sb.modules.streamTracking.streamData.recordLiveToday(id, name, day);
				}
				// ninou2, 02.10.2026: "give the correct hour using UTC"
				await sb.modules.streamTracking.streamData.recordStreamStart(id, name, stream.startedAt);
				await sb.modules.streamTracking.streamData.logStream(id, name, stream.startedAt);
				await sb.modules.streamTracking.streamData.addSeconds(id, name, plan.seconds);

				const channel = joined.find(i => i.Specific_ID === id);
				const category = stream.game ?? ((channel) ? await sb.modules.channelStats.getCurrentCategory(channel).catch(() => null) : null) ?? "no category";
				await sb.modules.streamTracking.streamData.addCategorySeconds(id, name, category, plan.seconds);
			}
			catch (e) {
				console.warn(`[streamer-streak] Aufzeichnung fehlgeschlagen fuer #${name}`, e);
			}
		}
	}
});
