import { defineChatModule } from "../../classes/chat-module.ts";

/**
 * Wiederholt geteilte Watch-Streaks in #ninou2 mit einem W dahinter (ninou2, 03.11.2026: "repost the same exact
 * share in the chat and maybe add W streak at the end of it"; alexmoderat: nur dort). Der eigene Streak hat watch-streak-progress.
 */
const CHANNEL = "ninou2";

export const repostText = (login: string, value: number) => `${login} watched ${value} consecutive streams and sparked a watch streak! W @${login} wW streak`;

export default defineChatModule({
	name: "watch-streak-repost",
	description: "Reposts shared watch streaks in #ninou2.",
	scope: "global",
	handlers: {
		usernotice: async (context) => {
			const { channel, msgId, tags, platform } = context;
			if (msgId !== "viewermilestone" || tags["msg-param-category"] !== "watch-streak" || channel.Name !== CHANNEL) {
				return;
			}

			const login = String(tags.login ?? "").toLowerCase();
			const value = Number.parseInt(String(tags["msg-param-value"] ?? ""), 10);
			if (login && login !== platform.selfName && Number.isFinite(value)) {
				await channel.send(repostText(login, value));
			}
		}
	}
});
