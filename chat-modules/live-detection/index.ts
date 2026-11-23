import { defineChatModule } from "../../classes/chat-module.ts";
import { CHANNEL_LIVE_SUBSCRIPTION_TITLE } from "../../commands/subscribe/index.ts";

/** Supibots chat-modules/live-detection: Whisper an alle mit "subscribe live" auf diesen Channel, wenn er live geht */
type SubData = { userId: number; };

export default defineChatModule({
	name: "live-detection",
	description: "Sends out PMs to all users subbed to the live event, whenever a channel set up there goes live.",
	scope: "global",
	handlers: {
		online: async (context) => {
			const { channel, platform } = context;
			const subscriptions = await core.Query.getRecordset<SubData[]>(rs => rs
				.select("User_Alias AS userId")
				.from("selfbot2_data", "Event_Subscription")
				.where("Active = %b", true)
				.where("Type = %s", CHANNEL_LIVE_SUBSCRIPTION_TITLE)
				.where("JSON_CONTAINS(Data, %s, %s) = %n", String(channel.ID), "$.channels", 1)
			);

			for (const { userId } of subscriptions) {
				const userData = await sb.User.get(userId);
				if (userData) {
					void platform.pm(`Channel ${channel.Name} has just gone live! https://twitch.tv/${channel.Name}`, userData);
				}
			}
		}
	}
});
