import { defineChatModule } from "../../classes/chat-module.ts";
import { getModLogChannel, sayModLog } from "../../singletons/moderation.ts";
import { createWatchNotifier } from "../../utils/watch-notice.ts";

/**
 * Meldet jede Nachricht eines beobachteten Accounts (globale Liste, !watchalert) im Mod-Log - kein Ban, aus sb-v2.
 * Gedrosselt (siehe utils/watch-notice.ts).
 */
const notifier = createWatchNotifier({ say: sayModLog });

export default defineChatModule({
	name: "watched-user-notice",
	description: "Reports messages of watched accounts (watchalert) in the mod log, without banning.",
	scope: "global",
	initialize: async () => {
		await sb.modules.watchAlerts.init();
	},
	handlers: {
		message: async (context) => {
			const { channel, user, message } = context;
			if (channel.Name === getModLogChannel()) {
				return;
			}

			const entry = sb.modules.watchAlerts.find(user.Twitch_ID, user.Name);
			if (entry) {
				await notifier.handle(user.Name, entry.reason, channel.Name, message);
			}
		}
	}
});
