import type { Channel } from "../../classes/channel.ts";
import { defineChatModule } from "../../classes/chat-module.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { FAKE_LIVE_MAX_DISTANCE } from "../../utils/image-hash.ts";

/**
 * Follow-Bot-Schutz bei neuen Followern (EventSub-WebSocket channel.follow), aus sb-v2s singletons/follow-announce.ts.
 * Nur in Channels mit !followprotection on (Channel_Data followProtection), der Bot muss dort Moderator sein.
 * Pruefungen:
 *  1. Follow-Bot: zufaelliger Name UND Standard-Profilbild -> Ban (kletztenbrot, 15.08.2026: 99/100 Follower)
 *  2. Fake-Live: Thumbnail-Hash gleicht dem Live-Stream eines Followers in einem ANDEREN Channel -> Ban + Meldung
 *     (singletons/fake-live.ts, Nachtasten im Cron fake-live-watch)
 * Nicht uebernommen: der CatQuery-Watchlist-Check.
 */

// Nur Kleinbuchstaben, keine Trenner, 9-16 Buchstaben, optional bis zu 4 Ziffern ("abalaktedeja")
export const FOLLOW_BOT_NAME_PATTERN = /^[a-z]{9,16}\d{0,4}$/;
export const FOLLOW_BOT_REASON = "Follow-bot account (auto-generated name pattern + default profile picture)";

/** Hat das Profilbild den Twitch-Standard? (URL enthaelt user-default-pictures) */
export const hasDefaultAvatar = (profileImageUrl: string | null | undefined) => Boolean(profileImageUrl?.includes("user-default-pictures"));

const checkFollowBot = async (channel: Channel, userId: string, login: string) => {
	if (!FOLLOW_BOT_NAME_PATTERN.test(login)) {
		return;
	}

	const user = await fetchTwitchUser(userId, { byId: true }).catch(() => null);
	if (!hasDefaultAvatar(user?.profile_image_url)) {
		return;
	}

	const ok = await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, userId, login), {
		reason: FOLLOW_BOT_REASON,
		publicReason: "Follow-bot account",
		status: "FOLLOW_BOT"
	});
	console.warn(`[follow-protection] ${(ok) ? "Gebannt" : "Ban fehlgeschlagen"}: ${login} in #${channel.Name}`);
};

export default defineChatModule({
	name: "follow-protection",
	description: "Bans likely follow-bot accounts on follow - only where followprotection is on.",
	scope: "global",
	handlers: {
		follow: async (context) => {
			const { channel, userId, userName, platform } = context;
			if (channel.Mode !== "Moderator" || (await channel.getDataProperty("followProtection")) !== true) {
				return;
			}

			console.log(`[follow-protection] Follow: ${userName} in #${channel.Name}`);
			await checkFollowBot(channel, userId, userName);
			await sb.modules.fakeLive.checkFakeLiveStream(platform, channel, userId, userName, FAKE_LIVE_MAX_DISTANCE);
		}
	}
});
