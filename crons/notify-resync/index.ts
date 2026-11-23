import { defineCron } from "../../classes/cron.ts";

/** Abonniert neue notify-live-/titlenotify-Eintraege nach (sb-v2: alle 10 min; doppelte Topics ueberspringt pubsub) */
export default defineCron({
	name: "notify-resync",
	expression: "0 */10 * * * *",
	description: "Re-subscribes the PubSub topics of all watched streamers (notify live, titlenotify).",
	code: async function notifyResync () {
		await sb.modules.notifications.subscribeAll();
	}
});
