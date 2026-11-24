import { defineChatModule } from "../../classes/chat-module.ts";
import { deobfuscate, getHiddenDomains, getLinkSpamReason, isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";
import * as spamDomains from "../../singletons/spam-domains.ts";
import { mayBanPhraseHit } from "../../utils/phrase-ban-gate.ts";
import { formatBanphraseReason, localizeViewbotReason } from "../../utils/ban-reason.ts";

/**
 * Kern der Moderation aus sb-v2: prueft jede Nachricht gegen Banphrases und Link-Spam.
 */

// Puffer fuer ueber zwei Nachrichten gesplittete Phrasen. Vorfall #rakialia01, 07.08.2026:
// "Add me on " / "discord. blaries1" - keine der beiden matcht "add me on discord" allein.
const SPLIT_WINDOW = 30_000;
const lastMessage = new Map<string, { text: string; at: number; }>();

const rememberMessage = (key: string, text: string) => {
	const at = Date.now();
	lastMessage.set(key, { text, at });
	setTimeout(() => {
		if (lastMessage.get(key)?.at === at) {
			lastMessage.delete(key);
		}
	}, SPLIT_WINDOW).unref();
};

export default defineChatModule({
	name: "banphrase-filter",
	description: "Bans or times out on moderation banphrase hits and link spam.",
	scope: "global",
	initialize: async () => {
		await spamDomains.initialize();
	},
	handlers: {
		message: async (context) => {
			const { channel, user, message, data } = context;
			const userId = user.Twitch_ID;
			// Der Bot laeuft als alexmoderat: eigene Nachrichten (z. B. "?caddbp ... <phrase>") nie pruefen
			if (!userId || userId === context.platform.selfId || channel.Mode !== "Moderator") {
				return;
			}

			const roles = rolesFromBadges(user.Name, data.badges);
			const evader = sb.modules.moderation.lowTrust.isBanEvader(userId);
			const suspicious = sb.modules.moderation.lowTrust.isSuspicious(userId);
			const trusted = isTrustedSender(roles);

			const lowerMessage = deobfuscate(message.toLowerCase());
			const bufferKey = `${channel.ID}:${userId}`;
			const previous = lastMessage.get(bufferKey);
			rememberMessage(bufferKey, lowerMessage);

			// Banphrase-Treffer
			// Immune Phrasen fallen schon in findMatch weg - so greift eine andere passende Phrase noch
			const state = await sb.modules.moderation.streamState(context.platform, channel);
			let matched = sb.modules.moderation.phrases.findMatch(channel.ID, lowerMessage, roles, state);
			if (!matched && previous && Date.now() - previous.at < SPLIT_WINDOW) {
				// trim() gegen Doppel-Leerzeichen an der Nahtstelle ("add me on " + " discord...")
				matched = sb.modules.moderation.phrases.findMatch(channel.ID, `${previous.text.trim()} ${lowerMessage.trim()}`, roles, state);
			}

			if (matched && !trusted) {
				// Diese Nachricht nicht als "previous" an die naechste kleben (Vorfall xliljakie/wtfeon, 17.09.2026:
				// eine harmlose Folgenachricht matchte nur, weil sie an den alten Link-Text angehaengt wurde)
				lastMessage.delete(bufferKey);
				if (!sb.modules.moderation.claim(context.messageId)) {
					return;
				}

				const penalty = sb.modules.moderation.penalty(matched, channel.ID, userId);
				if (!penalty.punish) {
					console.log(`[banphrase-filter] ESCALATE (1. Treffer, kein Timeout): ${user.Name} in #${channel.Name} "${matched.Phrase}"`);
					return;
				}

				const { duration } = penalty;

				const status = (evader) ? "BAN EVADER" : (suspicious) ? "SUSPICIOUS" : "REGULAR";
				sb.modules.moderation.phrases.recordHit(matched, channel.ID);

				// Nur komischer Name UND juenger als 7 Tage wird gebannt, sonst keine Aktion; Ban-Evader/Verdaechtige immer wie bisher
				if (!evader && !suspicious && !(await mayBanPhraseHit(user.Name, userId, matched, sb.modules.moderation.phrases.getPreset("sellerbot")?.ID ?? null))) {
					console.warn(`[banphrase-filter] "${matched.Phrase}" von ${user.Name} in #${channel.Name} - kein komischer Name oder aelter als 7 Tage, keine Aktion`);
					return;
				}

				const localizedReason = localizeViewbotReason(channel.Name, matched.Reason || matched.Phrase);
				const reason = formatBanphraseReason(localizedReason, context.platform.selfName);
				const ok = await sb.modules.moderation.actions.banUser(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), { reason, duration, status, automated: true });

				if (ok) {
					console.log(`[banphrase-filter] ${(duration) ? `TIMEOUT ${duration}s` : "BAN"} ${user.Name} in #${channel.Name} [${status}]`);
					if (!matched.Silent) {
						await sb.modules.moderation.actions.announceBan(channel.Name, user.Name, localizedReason, duration ?? null);
						await sb.modules.moderation.actions.announceAutobanCount(channel);
					}
				}

				return;
			}

			// Gelernte Spam-Domains und absichtlich versteckte Links (alexmoderat, 10.11.2026, Vorfall dovie.tv)
			if (!trusted) {
				const learned = spamDomains.findInMessage(message);
				const hidden = (learned) ? null : getHiddenDomains(message)[0] ?? null;
				const domain = learned ?? hidden;
				if (domain && sb.modules.moderation.claim(context.messageId)) {
					lastMessage.delete(bufferKey);
					const publicReason = (learned) ? `Spam link (${domain})` : `Hidden link (${domain})`;
					const status = (evader) ? "BAN EVADER LINKSPAM" : (suspicious) ? "SUSPICIOUS LINKSPAM" : "REGULAR LINKSPAM";
					const ok = await sb.modules.moderation.actions.banUser(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), {
						reason: formatBanphraseReason(publicReason, context.platform.selfName),
						status,
						automated: true
					});
					if (learned) {
						spamDomains.recordHit(learned);
					}
					else if (hidden) {
						// Versteckt gepostete Domain gleich lernen, damit sie auch offen geschrieben greift
						await spamDomains.addDomain(hidden, {
							learnedBy: `${context.platform.selfName} (hidden link)`,
							sourceChannel: channel.Name,
							sourceUser: user.Name,
							sourceMessage: message
						}).catch((e: unknown) => console.warn("[banphrase-filter] Spam-Domain speichern fehlgeschlagen", e));
					}

					console.log(`[banphrase-filter] ${(learned) ? "Gelernte Spam-Domain" : "Versteckter Link"} ${domain} von ${user.Name} in #${channel.Name}`);
					if (ok) {
						await sb.modules.moderation.actions.announceBan(channel.Name, user.Name, publicReason, null);
						await sb.modules.moderation.actions.announceAutobanCount(channel);
					}
					return;
				}
			}

			// Link-Spam
			const linkSpam = getLinkSpamReason(message, { isSuspicious: suspicious, isBanEvader: evader, isTrusted: trusted });
			if (!linkSpam || !sb.modules.moderation.claim(context.messageId)) {
				return;
			}

			console.log(`[banphrase-filter] Link-Spam von ${user.Name} in #${channel.Name}: ${linkSpam.domains.join(", ")}`);
			lastMessage.delete(bufferKey);

			// "best viewers" -> Domains ins sellerbot-Preset lernen
			if (lowerMessage.includes("best viewers")) {
				const preset = sb.modules.moderation.phrases.getPreset("sellerbot");
				if (preset) {
					for (const domain of linkSpam.domains) {
						const phrase = domain.toLowerCase().trim();
						if (phrase.length >= 4) {
							await sb.modules.moderation.phrases.addPhrase({ preset: preset.ID }, { phrase, reason: "seller bot", addedBy: context.platform.selfName });
							console.log(`[banphrase-filter] Seller-Domain ins Preset gelernt: ${phrase}`);
						}
					}
				}
			}

			// Einheitlich "Viewbot Services" (ninou2, 13.08.2026), ausser bei ninou2 als "seller bot" lokalisiert
			const localizedReason = localizeViewbotReason(channel.Name, "Viewbot Services");
			const reason = formatBanphraseReason(localizedReason, context.platform.selfName);
			const status = (evader) ? "BAN EVADER LINKSPAM" : (suspicious) ? "SUSPICIOUS LINKSPAM" : "REGULAR LINKSPAM";
			const ok = await sb.modules.moderation.actions.banUser(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), { reason, status, automated: true });

			if (ok) {
				await sb.modules.moderation.actions.announceBan(channel.Name, user.Name, localizedReason, null);
				await sb.modules.moderation.actions.announceAutobanCount(channel);
			}
		}
	}
});
