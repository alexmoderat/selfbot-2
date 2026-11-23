import { defineCron } from "../../classes/cron.ts";
import { fetchLiveStreams } from "../../utils/variables.ts";

/**
 * Rekord an gleichzeitig live Channels unter den eigenen (alle 5 Minuten), aus sb-v2. Die Logins werden mitgespeichert
 * ({record_channels}, ninou2, 18.11.2026), dazu der Rekord der Gesamt-Viewer aller gleichzeitig live Channels
 * ({viewers_record*}, ninou2, 22.11.2026), Channels mit ihren Viewern, meiste zuerst.
 */
export default defineCron({
	name: "live-record",
	expression: "15 */5 * * * *",
	description: "Tracks the record of simultaneously live channels and of their total viewers among the joined ones.",
	code: async function liveRecord () {
		const platform = sb.Platform.getAsserted("twitch");
		const channels = sb.Channel.getJoinableForPlatform(platform);

		const live: string[] = [];
		for (const channel of channels) {
			if (await channel.isLive()) {
				live.push(channel.Name);
			}
		}

		const { channelStats } = sb.modules;
		if (live.length > 0 && await channelStats.updateRecordIfHigher("live_channels", live.length, live)) {
			console.log(`[live-record] Neuer Rekord: ${live.length} live Channels (${live.join(", ")})`);
		}

		const ids = channels.map(i => i.Specific_ID).filter((i): i is string => Boolean(i));
		const streams = await fetchLiveStreams(ids).catch((e: unknown) => {
			console.warn("[live-record] Viewer-Rekord nicht abrufbar", e);
			return [];
		});
		const total = streams.reduce((sum, i) => sum + i.viewers, 0);
		const viewerChannels = streams
			.map(i => ({ login: i.login, viewers: i.viewers }))
			.sort((a, b) => b.viewers - a.viewers || a.login.localeCompare(b.login));
		if (total > 0 && await channelStats.updateRecordIfHigher("live_viewers", total, viewerChannels)) {
			console.log(`[live-record] Neuer Viewer-Rekord: ${total} Viewer in ${viewerChannels.length} Channels`);
		}
	}
});
