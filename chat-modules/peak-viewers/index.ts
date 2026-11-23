import { defineChatModule } from "../../classes/chat-module.ts";

/** Hoechste je gesehene Zuschauerzahl pro Channel und Jahr (PubSub video-playback viewcount, fuer !peak), aus sb-v2 */
const known = new Map<string, number>();

export default defineChatModule({
	name: "peak-viewers",
	description: "Records the highest viewer count ever seen per channel (for peak).",
	scope: "global",
	handlers: {
		videoPlayback: async (context) => {
			const payload = context.payload as { type?: string; viewers?: number; } | null;
			const viewers = Number(payload?.viewers);
			if (!context.channel || payload?.type !== "viewcount" || !Number.isFinite(viewers) || viewers <= 0) {
				return;
			}

			const year = new Date().getUTCFullYear();
			const key = `${context.broadcasterId}:${year}`;
			if ((known.get(key) ?? 0) >= viewers) {
				return;
			}

			known.set(key, viewers);
			await sb.modules.channelStats.recordPeakIfHigher(context.broadcasterId, context.channel.Name, year, viewers)
				.catch((e: unknown) => console.warn(`[peak-viewers] #${context.channel?.Name}`, e));
		}
	}
});
