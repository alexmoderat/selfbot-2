import { defineChatModule } from "../../classes/chat-module.ts";

/**
 * Loest die notify-live- und titlenotify-Ansagen aus (sb-v2: Teil von stream-status). PubSub-Topics der beobachteten
 * Streamer kommen auch ohne gejointen Channel an (context.channel ist dann null), entscheidend ist broadcasterId.
 */
type Playback = { type?: string; };
type BroadcastSettings = { old_status?: string; status?: string; old_game?: string; game?: string; };

export default defineChatModule({
	name: "notifications",
	description: "Posts notify-live announcements and title-change pings for watched streamers.",
	scope: "global",
	handlers: {
		videoPlayback: async (context) => {
			const type = (context.payload as Playback | null)?.type;
			if (type === "stream-up" || type === "stream-down") {
				await sb.modules.notifications.announceStreamState(context.broadcasterId, type === "stream-up");
			}
		},
		broadcastSettings: async (context) => {
			const payload = context.payload as BroadcastSettings | null;
			if (!payload) {
				return;
			}

			if (payload.old_game !== payload.game) {
				await sb.modules.notifications.recordGameChange(context.broadcasterId, payload.game ?? null).catch(() => {});
			}
			// Titel-Alarm nur beim Titel, nicht bei reinem Kategoriewechsel
			if (payload.old_status !== payload.status && payload.status) {
				await sb.modules.notifications.announceTitleChange(context.broadcasterId, payload.status, payload.game);
			}
		}
	}
});
