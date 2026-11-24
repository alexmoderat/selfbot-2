import { defineChatModule } from "../../classes/chat-module.ts";
import type { Channel } from "../../classes/channel.ts";
import { isEmoteOnly, isGeneratedName, isShoutoutText, isYoungAccount } from "../../utils/emote-wave.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { getActiveEmoteSetId, getEmotesInSet, getGlobalEmotes } from "../../utils/seventv.ts";
import { isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";
import { accountAgeDays } from "../../utils/twitch-lists.ts";

/**
 * Bannt Accounts der Emote-Spam-Welle in Channels mit dem Schalter emoteWaveBan (alexmoderat, 15.11.2026: kickster1010, von
 * ~30 Tage alten Accounts mit generierten Namen geflutet; "nur dort, strenge Kombi"). Nur wenn ALLE drei zutreffen: Nachricht besteht
 * nur aus Emotes (mind. 3) oder ist ein Shoutout-Text, Konto juenger als 60 Tage, generierter Name. Mods/VIPs/Subs sind ausgenommen.
 */
const PUBLIC_REASON = "Automated bot detection";
const CACHE_MS = 10 * 60_000;
const cache = new Map<number, { names: Set<string>; at: number; }>();

const knownEmoteNames = async (channel: Channel) => {
	const hit = cache.get(channel.ID);
	if (hit && Date.now() - hit.at < CACHE_MS) {
		return hit.names;
	}

	const names = new Set<string>();
	try {
		for (const emote of await getEmotesInSet(await getActiveEmoteSetId(channel))) {
			names.add(emote.alias);
		}
		for (const emote of await getGlobalEmotes()) {
			names.add(emote.name);
		}
	}
	catch (e) {
		console.warn(`[emote-wave-ban] 7TV-Emotes von #${channel.Name} nicht ladbar`, e);
	}

	cache.set(channel.ID, { names, at: Date.now() });
	return names;
};

export default defineChatModule({
	name: "emote-wave-ban",
	description: "In channels with the emoteWaveBan switch: bans young accounts with generated names that post only emotes or shoutout begging.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, data, platform } = context;
			const userId = user.Twitch_ID;
			if (!userId || userId === platform.selfId || channel.Mode !== "Moderator" || (await channel.getDataProperty("emoteWaveBan")) !== true) {
				return;
			}
			// Billigste Pruefungen zuerst: Name und Rolle, dann Emote-Form, zuletzt die Kontoalter-Abfrage
			else if (!isGeneratedName(user.Name) || isTrustedSender(rolesFromBadges(user.Name, data.badges))) {
				return;
			}
			else if (!isShoutoutText(message) && !isEmoteOnly(message, data.emotesRaw, await knownEmoteNames(channel))) {
				return;
			}

			const age = await accountAgeDays(userId, { byId: true });
			if (!isYoungAccount(age)) {
				return;
			}
			else if (!sb.modules.moderation.claim(context.messageId)) {
				return;
			}

			console.warn(`[emote-wave-ban] ${user.Name} in #${channel.Name} (${Math.round(age?.ageDays ?? 0)} Tage): "${message}"`);
			const { actions } = sb.modules.moderation;
			await actions.autoBan(actions.targetFromChannel(channel, userId, user.Name), {
				reason: formatAutoBanReason(PUBLIC_REASON, platform.selfName),
				publicReason: PUBLIC_REASON,
				status: "EMOTE_WAVE"
			}).catch(() => false);
		}
	}
});
