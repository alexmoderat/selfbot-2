import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason, formatBanphraseReason, localizeViewbotReason } from "../../utils/ban-reason.ts";
import { deobfuscate, getLinkSpamReason } from "../../utils/text-analysis.ts";
import { accountAgeDays } from "../../utils/twitch-lists.ts";
import { mayBanPhraseHit } from "../../utils/phrase-ban-gate.ts";

/**
 * Nachrichten, die Twitchs AutoMod zurueckhaelt (PubSub automod-queue), aus sb-v2. Diese Nachrichten laufen NICHT
 * durch banphrase-filter, deshalb hier dieselbe Reason-Logik (localizeViewbotReason). Pruefreihenfolge:
 *   1. Banphrase (global -> Channel -> Preset)
 *   2. Link-Spam
 *   3. Verdaechtige @mention-Token (>= 2 gemischte Schreibweise, VIP/Sub ausgenommen)
 *   4. Account juenger als 7 Tage (Schalter "autoban agecheck")
 * Bei jedem Treffer wird die Nachricht in der Queue abgelehnt (DENY) und der User gebannt.
 */
const ACCOUNT_MIN_AGE_DAYS = 7;

type AutomodPayload = {
	type?: string;
	data?: {
		id?: string;
		status?: string;
		reason_code?: string;
		resolver_login?: string;
		message?: {
			id?: string;
			content?: { text?: string; };
			sender?: { user_id?: string; login?: string; badges?: { id: string; }[] | null; };
		};
	};
};

export const findMentionTokens = (text: string) => text.match(/@[A-Za-z0-9]*[a-z][A-Z][A-Za-z0-9]*/g) ?? [];

const denyMessage = async (messageId: string, selfId: string) => {
	const response = await core.Got.get("Helix")({
		method: "POST",
		url: "moderation/automod/message",
		json: { user_id: selfId, msg_id: messageId, action: "DENY" },
		responseType: "text"
	}).catch(() => null);

	if (!response?.ok) {
		console.warn(`[automod-queue] Deny fehlgeschlagen (${response?.statusCode ?? "?"})`);
	}
};

export default defineChatModule({
	name: "automod-queue",
	description: "Checks messages held by AutoMod and bans on hits.",
	scope: "global",
	handlers: {
		automodQueue: async (context) => {
			const { channel, platform } = context;
			const payload = context.payload as AutomodPayload | null;
			const data = payload?.data;
			if (!channel || !data) {
				return;
			}

			const message = data.message ?? {};
			const text = message.content?.text;
			const userId = message.sender?.user_id ?? null;
			const login = message.sender?.login ?? String(userId ?? "?");
			const messageId = data.id ?? message.id ?? null;
			const status = data.status ?? "";

			// Nur zurueckgehaltene Nachrichten pruefen; genehmigte/abgelehnte nur loggen
			if (payload.type !== "automod_caught_message" || status !== "PENDING") {
				if (status === "ALLOWED" || status === "DENIED") {
					console.log(`[automod-queue] ${status}: "${text ?? "?"}" von ${login} in #${channel.Name}${(data.resolver_login) ? ` - by ${data.resolver_login}` : ""}`);
				}
				return;
			}
			else if (!text || !userId || !messageId) {
				console.warn("[automod-queue] Nachricht ohne Text/User/ID - uebersprungen");
				return;
			}

			console.warn(`[automod-queue] Held: "${text}" von ${login} in #${channel.Name} (${data.reason_code ?? "?"})`);
			const target = sb.modules.moderation.actions.targetFromChannel(channel, userId, login);
			const punish = async (reason: string, publicReason: string, statusTag: string, duration: number | null = null) => {
				void denyMessage(messageId, platform.selfId);
				await sb.modules.moderation.actions.autoBan(target, { reason, publicReason, duration, status: statusTag, automated: true });
			};

			// 1. Banphrase
			// Wie banphrase-filter normalisiert - vorher nur kleingeschrieben, verschleierte Schrift lief durch (26.10.2026)
			const state = await sb.modules.moderation.streamState(platform, channel);
			const matched = sb.modules.moderation.phrases.findMatch(channel.ID, deobfuscate(text).toLowerCase(), {}, state);
			if (matched) {
				sb.modules.moderation.phrases.recordHit(matched, channel.ID);
				if (!(await mayBanPhraseHit(login, userId, matched, sb.modules.moderation.phrases.getPreset("sellerbot")?.ID ?? null))) {
					console.warn(`[automod-queue] Banphrase "${matched.Phrase}" von ${login} in #${channel.Name} - kein komischer Name oder aelter als 7 Tage, keine Aktion (Nachricht bleibt in der Queue)`);
					return;
				}
				const penalty = sb.modules.moderation.penalty(matched, channel.ID, userId);
				if (!penalty.punish) {
					// Escalate: 1. Treffer nur zaehlen - die Nachricht bleibt trotzdem in der AutoMod-Queue abgelehnt
					void denyMessage(messageId, platform.selfId);
					return;
				}

				const label = localizeViewbotReason(channel.Name, matched.Reason || matched.Phrase);
				await punish(formatBanphraseReason(label, platform.selfName), label, "AUTOMOD", penalty.duration);
				return;
			}

			// 2. Link-Spam
			if (getLinkSpamReason(text)) {
				const label = localizeViewbotReason(channel.Name, "Viewbot Services");
				await punish(formatBanphraseReason(label, platform.selfName), label, "AUTOMOD");
				return;
			}

			// 3. Verdaechtige @mention-Token
			// null = Badges unbekannt (EventSub): dann nicht bannen, es koennte ein VIP oder Sub sein
			const isVipOrSub = message.sender?.badges === null || (message.sender?.badges ?? []).some(i => ["vip", "subscriber", "founder"].includes(i.id));
			if (!isVipOrSub && findMentionTokens(text).length >= 2) {
				const label = "Suspicious tracking token in message";
				await punish(formatAutoBanReason(label, platform.selfName), label, "AUTOMOD_TOKEN");
				return;
			}

			// 4. Frischer Account
			if ((await channel.getDataProperty("autobanAgecheckDisabled")) === true) {
				console.log(`[automod-queue] Alterscheck in #${channel.Name} deaktiviert - ${login} durchgelassen`);
				return;
			}

			const age = await accountAgeDays(userId, { byId: true });
			if (age && age.ageDays < ACCOUNT_MIN_AGE_DAYS) {
				const label = `Account younger than ${ACCOUNT_MIN_AGE_DAYS} days`;
				await punish(formatAutoBanReason(label, platform.selfName), label, "AUTOMOD_NEWACCOUNT");
				return;
			}

			console.log("[automod-queue] Keine Regel getroffen, Nachricht bleibt in der Queue");
		}
	}
});
