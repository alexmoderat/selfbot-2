import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { deobfuscate, isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Uebersetzt Nachrichten in nicht-lateinischer Schrift ins Englische und prueft sie gegen die bestehenden Banphrases,
 * aus sb-v2 (Vorfall #ytposidonyt, 22.08.2026: "Соси" matchte keine Banphrase). Keine eigene Wortliste: alle
 * hinterlegten Beleidigungen greifen so in jeder Sprache. Standardmaessig AUS (Fehluebersetzungen), pro Channel per
 * !langmod on. MyMemory statt Google: die inoffizielle Google-Endpoint blockte die Server-IP mit 429 (22.08.2026).
 */
const NON_LATIN = /[Ѐ-ӿԀ-ԯ؀-ۿݐ-ݿ一-鿿぀-ヿ가-힯֐-׿฀-๿Ͱ-Ͽ]/g;
const MIN_NON_LATIN_CHARS = 2;

export const countNonLatin = (text: string) => text.match(NON_LATIN)?.length ?? 0;

const translateToEnglish = async (text: string): Promise<string | null> => {
	const response = await core.Got.get("Global")<{ responseData?: { translatedText?: string; }; }>({
		url: "https://api.mymemory.translated.net/get",
		searchParams: { q: text, langpair: "autodetect|en" },
		timeout: { request: 5000 }
	}).catch((e: unknown) => {
		console.warn("[language-moderation] Uebersetzung fehlgeschlagen", e);
		return null;
	});

	return response?.body.responseData?.translatedText?.trim() || null;
};

export default defineChatModule({
	name: "language-moderation",
	description: "Translates messages in non-Latin scripts and checks them against ban phrases (opt-in, langmod on).",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, data, platform } = context;
			const userId = user.Twitch_ID;
			if (!userId || userId === platform.selfId || channel.Mode !== "Moderator") {
				return;
			}
			else if ((await channel.getDataProperty("languageModeration")) !== true) {
				return;
			}

			const roles = rolesFromBadges(user.Name, data.badges);
			if (isTrustedSender(roles) || countNonLatin(message) < MIN_NON_LATIN_CHARS) {
				return;
			}

			const translated = await translateToEnglish(message);
			if (!translated) {
				return;
			}

			// Wie bisher nur VIP-Immunitaet, keine Sub-Immunitaet
			const state = await sb.modules.moderation.streamState(platform, channel);
			const matched = sb.modules.moderation.phrases.findMatch(channel.ID, deobfuscate(translated.toLowerCase()), { isVip: roles.isVip }, state);
			if (!matched || !sb.modules.moderation.claim(context.messageId)) {
				return;
			}

			const penalty = sb.modules.moderation.penalty(matched, channel.ID, userId);
			if (!penalty.punish) {
				return;
			}

			const label = `${matched.Reason || matched.Phrase} (translated)`;
			console.warn(`[language-moderation] ${user.Name} in #${channel.Name}: "${message}" -> "${translated}"`);
			await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), {
				reason: formatAutoBanReason(label, platform.selfName),
				publicReason: label,
				duration: penalty.duration,
				status: "TRANSLATED"
			});
		}
	}
});
