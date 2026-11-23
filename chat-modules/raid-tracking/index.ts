import { defineChatModule } from "../../classes/chat-module.ts";

/** Eingehende Raids aufzeichnen (fuer !raids), aus sb-v2 */
export default defineChatModule({
	name: "raid-tracking",
	description: "Records incoming raids (for raids).",
	scope: "global",
	handlers: {
		usernotice: async (context) => {
			const { channel, msgId, tags } = context;
			const login = String(tags["msg-param-login"] ?? "");
			if (msgId !== "raid" || !login || !channel.Specific_ID) {
				return;
			}

			const display = String(tags["msg-param-displayName"] || login);
			await sb.modules.channelStats.recordRaid(channel, login, display, Number(tags["msg-param-viewerCount"] ?? 0))
				.catch((e: unknown) => console.warn(`[raid-tracking] ${login} in #${channel.Name}`, e));
		}
	}
});
