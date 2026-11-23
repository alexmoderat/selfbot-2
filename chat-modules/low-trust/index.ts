import { defineChatModule } from "../../classes/chat-module.ts";
import { formatBanphraseReason, localizeViewbotReason } from "../../utils/ban-reason.ts";
import { PROMO_PHRASE_PATTERNS, deobfuscateLoose, getFollowFarmReason, getSuspiciousLinkReason } from "../../utils/text-analysis.ts";

/**
 * Nachrichten von Usern, die Twitch als verdaechtig markiert hat (PubSub low-trust-users), aus sb-v2:
 *   low_trust_user_treatment_update  Status aendert sich -> nur Zustand pflegen (low-trust-state.ts)
 *   low_trust_user_new_message       Nachricht pruefen -> Banphrase, Follow-Farm, Link-Spam (strenger als im Chat)
 * Schalter "autoban spam" (Channel_Data autobanSpamDisabled).
 */
type LowTrustPayload = {
	type?: string;
	data?: {
		target_user?: string;
		target_user_id?: string;
		treatment?: string;
		updated_by?: { login?: string; };
		message_id?: string;
		message_content?: { text?: string; };
		message?: { text?: string; content?: { text?: string; }; };
		low_trust_user?: {
			id?: string;
			login?: string;
			user_id?: string;
			user_login?: string;
			treatment?: string;
			low_trust_status?: string;
			ban_evasion_evaluation?: string;
			updated_by?: { login?: string; };
			sender?: { user_id?: string; login?: string; };
		};
	};
};

const normalizePhrase = (raw: string | undefined) => String(raw ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/** Auffaellige Domains und Promo-Formulierungen ins sellerbot-Preset lernen */
export const promoVariants = (messageText: string, domains: readonly string[]) => {
	const learned = new Set<string>();
	for (const domain of domains) {
		const phrase = normalizePhrase(domain);
		if (phrase.length >= 4) {
			learned.add(phrase);
		}
	}
	for (const pattern of PROMO_PHRASE_PATTERNS) {
		const phrase = normalizePhrase(messageText.match(pattern)?.[0]);
		if (phrase.length >= 4) {
			learned.add(phrase);
		}
	}

	return [...learned];
};

export default defineChatModule({
	name: "low-trust",
	description: "Checks messages of flagged users more strictly and keeps their status.",
	scope: "global",
	handlers: {
		lowTrust: async (context) => {
			const { channel, platform } = context;
			const payload = context.payload as LowTrustPayload | null;
			const data = payload?.data;
			if (!channel || !data) {
				return;
			}

			const ltu = data.low_trust_user ?? {};
			const userId = ltu.sender?.user_id ?? data.target_user_id ?? ltu.id ?? ltu.user_id ?? null;
			const login = (ltu.sender?.login ?? data.target_user ?? ltu.login ?? ltu.user_login ?? "?").toLowerCase();
			const status = ltu.treatment ?? data.treatment ?? ltu.low_trust_status ?? "?";

			// Statusaenderung
			if (payload.type === "low_trust_user_treatment_update") {
				const updatedBy = ltu.updated_by?.login ?? data.updated_by?.login;
				console.log(`[low-trust] Status-Update: ${login} in #${channel.Name} -> ${status}${(updatedBy) ? ` (by ${updatedBy})` : ""}`);
				if (userId) {
					sb.modules.moderation.lowTrust.applyTreatment(userId, status);
				}
				return;
			}
			else if (payload.type !== "low_trust_user_new_message") {
				console.log(`[low-trust] Unbekannter Typ in #${channel.Name}: ${payload.type ?? "?"}`);
				return;
			}

			// Nachricht eines markierten Users
			const messageText = data.message_content?.text ?? data.message?.content?.text ?? data.message?.text ?? "";
			const banEvaluation = ltu.ban_evasion_evaluation ?? "UNKNOWN";
			if (banEvaluation === "LIKELY_EVADER" && userId) {
				sb.modules.moderation.lowTrust.markEvader(userId);
				console.warn(`[low-trust] LIKELY_EVADER erkannt: ${login}`);
			}

			console.warn(`[low-trust] Nachricht: ${login} in #${channel.Name} (${status}, eval:${banEvaluation}): "${messageText}"`);
			if (!userId || channel.Mode !== "Moderator") {
				return;
			}
			else if ((await channel.getDataProperty("autobanSpamDisabled")) === true) {
				console.log(`[low-trust] Spam-Autoban in #${channel.Name} deaktiviert - skip ${login}`);
				return;
			}
			else if (!messageText) {
				console.warn(`[low-trust] Leerer Text von ${login} - Phrasen-Check uebersprungen`);
				return;
			}

			const target = sb.modules.moderation.actions.targetFromChannel(channel, userId, login);
			const evader = sb.modules.moderation.lowTrust.isBanEvader(userId);
			const suspicious = sb.modules.moderation.lowTrust.isSuspicious(userId);

			// 1. Banphrase - NFKC zusaetzlich zur Deobfuskierung, so war es im alten Handler
			const lower = deobfuscateLoose(messageText.normalize("NFKC").toLowerCase());
			const state = await sb.modules.moderation.streamState(platform, channel);
			const matched = sb.modules.moderation.phrases.findMatch(channel.ID, lower, {}, state);
			if (matched) {
				if (!sb.modules.moderation.claim(data.message_id)) {
					return;
				}

				sb.modules.moderation.phrases.recordHit(matched, channel.ID);

				const penalty = sb.modules.moderation.penalty(matched, channel.ID, userId);
				if (!penalty.punish) {
					return;
				}

				const label = localizeViewbotReason(channel.Name, matched.Reason || matched.Phrase);
				await sb.modules.moderation.actions.autoBan(target, {
					reason: formatBanphraseReason(label, platform.selfName),
					publicReason: label,
					duration: penalty.duration,
					status: (evader) ? "BAN EVADER" : (suspicious) ? "SUSPICIOUS" : "SUSPICIOUS MSG",
					automated: true
				});
				return;
			}

			// 1b. Follow-Farm / Discord-Rekrutierung ohne Link
			const followFarm = getFollowFarmReason(messageText);
			if (followFarm && sb.modules.moderation.claim(data.message_id)) {
				await sb.modules.moderation.actions.autoBan(target, {
					reason: formatBanphraseReason(followFarm.reason, platform.selfName),
					publicReason: followFarm.reason,
					status: (evader) ? "BAN EVADER FOLLOW-FARM" : "FOLLOW-FARM",
					automated: true
				});
				return;
			}

			// 2. Link-Spam (strengere Regeln als im normalen Chat)
			const linkSpam = getSuspiciousLinkReason(messageText, status);
			if (!linkSpam || !sb.modules.moderation.claim(data.message_id)) {
				return;
			}

			console.warn(`[low-trust] Link-Spam von ${login} in #${channel.Name}: ${linkSpam.domains.join(", ")}`);
			const preset = sb.modules.moderation.phrases.getPreset("sellerbot");
			if (preset) {
				const learned = promoVariants(messageText, linkSpam.domains);
				for (const phrase of learned) {
					await sb.modules.moderation.phrases.addPhrase({ preset: preset.ID }, {
						phrase,
						reason: `Auto-learned promo (suspicious:${channel.Name})`,
						addedBy: platform.selfName
					}).catch(() => {});
				}
				if (learned.length > 0) {
					console.log(`[low-trust] ${learned.length} Promo-Banphrase(n) gelernt: ${learned.join(", ")}`);
				}
			}

			const label = localizeViewbotReason(channel.Name, "Viewbot Services");
			await sb.modules.moderation.actions.autoBan(target, {
				reason: formatBanphraseReason(label, platform.selfName),
				publicReason: label,
				status: (evader) ? "BAN EVADER LINKSPAM" : "SUSPICIOUS LINKSPAM"
			});
		}
	}
});
