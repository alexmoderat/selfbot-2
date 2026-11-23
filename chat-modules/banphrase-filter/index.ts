import { defineChatModule } from "../../classes/chat-module.ts";
import * as phrases from "../../singletons/moderation-phrases.ts";
import { isBanEvader, isSuspicious } from "../../singletons/low-trust-state.ts";
import { announceAutobanCount, announceBan, banUser, bumpOffense, getStreamTitle, targetFromChannel } from "../../singletons/moderation.ts";
import { getConfig } from "../../config.ts";
import { deobfuscate, getLinkSpamReason, isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";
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

// Eskalierende Phrasen: 1. Treffer nur zaehlen, 2. Timeout in Basislaenge, ab dem 3. permanenter Ban.
// Zaehler verfaellt nach 24 h ohne neuen Treffer, reiner In-Memory-Zaehler.
const ESCALATE_IDLE = 24 * 60 * 60 * 1000;
const escalation = new Map<string, { count: number; at: number; }>();

export const bumpEscalation = (key: string, now: number = Date.now()) => {
	const previous = escalation.get(key);
	const count = (previous && now - previous.at < ESCALATE_IDLE) ? previous.count + 1 : 1;
	escalation.set(key, { count, at: now });
	return count;
};

/**
 * Zustand fuer "moderation" im eval (alexmoderat, 05.11.2026: "bei banphrases triggered sowie hier" - pajbots
 * sb.modules.moderation mit banphrasesTriggered und config). Zeiten in Millisekunden.
 */
export const getModerationStats = (now: number = Date.now()) => {
	const { reloadInterval, ...stats } = phrases.getStats();
	return {
		...stats,
		activeEscalations: [...escalation.values()].filter(i => now - i.at < ESCALATE_IDLE).length,
		config: {
			splitWindow: SPLIT_WINDOW,
			escalateIdle: ESCALATE_IDLE,
			escalateDefaultTimeout: 60,
			...getConfig().values.moderation,
			reloadInterval
		}
	};
};

export default defineChatModule({
	name: "banphrase-filter",
	description: "Bans or times out on moderation banphrase hits and link spam.",
	scope: "global",
	initialize: async () => {
		await phrases.initialize();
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
			const evader = isBanEvader(userId);
			const suspicious = isSuspicious(userId);
			const trusted = isTrustedSender(roles);

			const lowerMessage = deobfuscate(message.toLowerCase());
			const bufferKey = `${channel.ID}:${userId}`;
			const previous = lastMessage.get(bufferKey);
			rememberMessage(bufferKey, lowerMessage);

			// Banphrase-Treffer
			// Immune Phrasen fallen schon in findMatch weg - so greift eine andere passende Phrase noch
			const online = await context.platform.isChannelLive(channel) === true;
			const title = (online && channel.Specific_ID && phrases.hasTitleKeywords(channel.ID)) ? await getStreamTitle(channel.Specific_ID) : null;
			const state = { online, title };
			let matched = phrases.findMatch(channel.ID, lowerMessage, roles, state);
			if (!matched && previous && Date.now() - previous.at < SPLIT_WINDOW) {
				// trim() gegen Doppel-Leerzeichen an der Nahtstelle ("add me on " + " discord...")
				matched = phrases.findMatch(channel.ID, `${previous.text.trim()} ${lowerMessage.trim()}`, roles, state);
			}

			if (matched && !trusted) {
				// Diese Nachricht nicht als "previous" an die naechste kleben (Vorfall xliljakie/wtfeon, 17.09.2026:
				// eine harmlose Folgenachricht matchte nur, weil sie an den alten Link-Text angehaengt wurde)
				lastMessage.delete(bufferKey);
				let duration = matched.Duration;

				if (matched.Incremental) {
					const { repeatedOffensesThreshold, maxTimeoutDuration } = getConfig().values.moderation;
					const count = bumpOffense(`${channel.ID}:${userId}:${matched.ID}`, repeatedOffensesThreshold * 1000);
					duration = phrases.incrementalDuration(matched.Duration, matched.Multiplier, count, maxTimeoutDuration);
				}
				else if (matched.Escalate) {
					const count = bumpEscalation(`${channel.ID}:${userId}:${matched.ID}`);
					if (count <= 1) {
						console.log(`[banphrase-filter] ESCALATE (1. Treffer, kein Timeout): ${user.Name} in #${channel.Name} "${matched.Phrase}"`);
						return;
					}

					duration = (count === 2) ? (matched.Duration ?? 60) : null;
				}

				const status = (evader) ? "BAN EVADER" : (suspicious) ? "SUSPICIOUS" : "REGULAR";
				phrases.recordHit(matched, channel.ID);

				const localizedReason = localizeViewbotReason(channel.Name, matched.Reason || matched.Phrase);
				const reason = formatBanphraseReason(localizedReason, context.platform.selfName);
				const ok = await banUser(targetFromChannel(channel, userId, user.Name), { reason, duration, status, automated: true });

				if (ok) {
					console.log(`[banphrase-filter] ${(duration) ? `TIMEOUT ${duration}s` : "BAN"} ${user.Name} in #${channel.Name} [${status}]`);
					if (!matched.Silent) {
						await announceBan(channel.Name, user.Name, localizedReason, duration ?? null);
						await announceAutobanCount(channel);
					}
				}

				return;
			}

			// Link-Spam
			const linkSpam = getLinkSpamReason(message, { isSuspicious: suspicious, isBanEvader: evader, isTrusted: trusted });
			if (!linkSpam) {
				return;
			}

			console.log(`[banphrase-filter] Link-Spam von ${user.Name} in #${channel.Name}: ${linkSpam.domains.join(", ")}`);
			lastMessage.delete(bufferKey);

			// "best viewers" -> Domains ins sellerbot-Preset lernen
			if (lowerMessage.includes("best viewers")) {
				const preset = phrases.getPreset("sellerbot");
				if (preset) {
					for (const domain of linkSpam.domains) {
						const phrase = domain.toLowerCase().trim();
						if (phrase.length >= 4) {
							await phrases.addPhrase({ preset: preset.ID }, { phrase, reason: "seller bot", addedBy: context.platform.selfName });
							console.log(`[banphrase-filter] Seller-Domain ins Preset gelernt: ${phrase}`);
						}
					}
				}
			}

			// Einheitlich "Viewbot Services" (ninou2, 13.08.2026), ausser bei ninou2 als "seller bot" lokalisiert
			const localizedReason = localizeViewbotReason(channel.Name, "Viewbot Services");
			const reason = formatBanphraseReason(localizedReason, context.platform.selfName);
			const status = (evader) ? "BAN EVADER LINKSPAM" : (suspicious) ? "SUSPICIOUS LINKSPAM" : "REGULAR LINKSPAM";
			const ok = await banUser(targetFromChannel(channel, userId, user.Name), { reason, status, automated: true });

			if (ok) {
				await announceBan(channel.Name, user.Name, localizedReason, null);
				await announceAutobanCount(channel);
			}
		}
	}
});
