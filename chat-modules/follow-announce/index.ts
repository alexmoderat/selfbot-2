import { defineChatModule } from "../../classes/chat-module.ts";

/** Follow-Ansage, opt-in je Channel (followmessage on), aus sb-v2s follow-announce; {user} = neuer Follower */
export const DEFAULT_FOLLOW_MESSAGE = "@{user}, thanks for the follow!";

export default defineChatModule({
	name: "follow-announce",
	description: "Posts a thank-you message for new followers (opt-in via followmessage).",
	scope: "global",
	handlers: {
		follow: async (context) => {
			const { channel } = context;
			if ((await channel.getDataProperty("followMessage")) !== true) {
				return;
			}

			const template = (await channel.getDataProperty("followMessageText")) || DEFAULT_FOLLOW_MESSAGE;
			await channel.send(template.replaceAll("{user}", context.userDisplayName || context.userName));
		}
	}
});
