import { defineChatModule } from "../../classes/chat-module.ts";

/**
 * Automatischer zweiteiliger Shoutout beim Reinraiden, aus sb-v2 (ninou2, 12./13.08.2026): sofort "just raided",
 * nach 5-10 s der Dank mit Link. Opt-in je Channel ueber raidshoutout on (Default aus seit 22.08.2026).
 */
const DELAY_MIN_MS = 5000;
const DELAY_MAX_MS = 10_000;

// Emote-Zeilen nur fuer ninou2 (ausdruecklicher Wunsch, 13.08.2026), kein globales Feature
export const raidIntro = (channel: string, displayName: string, viewerCount: string | undefined) => (
	((viewerCount) ? `@${displayName} just raided the channel with ${viewerCount} raiders!` : `@${displayName} just raided the channel!`)
	+ ((channel === "ninou2") ? " PagMan PagFlag PagRace pagm widePagMan PagBounce" : "")
);

// Leerzeichen vor dem Komma, sonst erkennen BTTV/7TV/FFZ "peepoLove," nicht (ninou2, 13.08.2026)
export const raidThanks = (channel: string, displayName: string, login: string) => (
	`Thank you very much for the raid @${displayName}${(channel === "ninou2") ? " berryKiss peepoLove" : ""} , make sure to check them out at: twitch.tv/${login}`
);

export default defineChatModule({
	name: "raid-shoutout",
	description: "Posts a two-part shoutout when the channel gets raided (opt-in via raidshoutout).",
	scope: "global",
	handlers: {
		usernotice: async (context) => {
			const { channel, msgId, tags } = context;
			if (msgId !== "raid" || (await channel.getDataProperty("raidShoutout")) !== true) {
				return;
			}

			const login = String(tags["msg-param-login"] ?? "");
			if (!login) {
				return;
			}

			const displayName = String(tags["msg-param-displayName"] ?? "") || login;
			const viewerCount = String(tags["msg-param-viewerCount"] ?? "") || undefined;
			await channel.send(raidIntro(channel.Name, displayName, viewerCount));

			setTimeout(() => {
				void channel.send(raidThanks(channel.Name, displayName, login))
					.then(() => console.log(`[raid-shoutout] Shoutout fuer ${login} in #${channel.Name}`))
					.catch((e: unknown) => console.warn(`[raid-shoutout] #${channel.Name}`, e));
			}, DELAY_MIN_MS + Math.random() * (DELAY_MAX_MS - DELAY_MIN_MS));
		}
	}
});
