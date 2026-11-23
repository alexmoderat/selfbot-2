import { SupiDate } from "supi-core";

import type { ChatModuleEventMap } from "../classes/chat-module.ts";
import { formatAutoBanReason } from "../utils/ban-reason.ts";
import { deobfuscate, getUniqueDomains, isAllowlistedDomain, isTrustedSender, rolesFromBadges } from "../utils/text-analysis.ts";
import { accountAgeDays } from "../utils/twitch-lists.ts";
import {
	COMBINE_CATEGORIES,
	COMBINE_WINDOW,
	MIN_GAP,
	NEW_ACCOUNT_MAX_AGE,
	WINDOW,
	collapseUnambiguousTlds,
	type NetworkBotRule
} from "../utils/network-bot-rules.ts";

// Gemeinsame Ausfuehrung der Bot-Netz-Muster-Module (Regeln stammen aus dem Austausch mit CatQuery), aus sb-v2s v2/utils/network-bot-detector.ts. Jede Regel hat
// einen eigenen Namensraum in Normalized_Text ("fm::", "vb::", ...), damit sich die Kategorien nicht gegenseitig
// die Sichtungszahlen verfaelschen. Gezaehlt werden nur Channels, in denen dieser Bot mitliest (kein Firehose).

// dc/sm: letzte Nachricht pro User+Channel, fuer ueber zwei Nachrichten gesplittete Ansprachen
const lastMessages = new Map<string, { text: string; at: number; }>();

/**
 * Sichtungen, die zaehlen. "fm" hat kein Muster und trifft jeden Text - dort zaehlt nur der SELBE Account
 * (fynn251617, 25.09.2026: "hi" kam von 127 echten Accounts in 148 Channels und bannte jeden Neuling).
 * Die Kategorien mit Muster zaehlen bewusst ueber Accounts hinweg: dasselbe Bot-Netz nutzt viele Accounts.
 */
const countChannels = async (rule: NetworkBotRule, key: string, userId: string) => {
	const cutoff = new SupiDate(Date.now() - WINDOW);
	return await core.Query.getRecordset<number | undefined>(rs => {
		rs.select("COUNT(DISTINCT Channel) AS Count")
			.from("selfbot2_data", "First_Message_Sighting")
			.where("Normalized_Text = %s", key)
			.where("Seen_At >= %dt", cutoff)
			.single()
			.flat("Count");

		if (rule.category === "fm") {
			rs.where("User_ID = %s", userId);
		}

		return rs;
	});
};

/** Sichtung speichern - ausser dieselbe Nachricht kam binnen 5 s schon (Shared-Chat-Duplikat, CatQuery-Vorgabe) */
const recordSighting = async (key: string, userId: string, channelName: string): Promise<boolean> => {
	const last = await core.Query.getRecordset<SupiDate | undefined>(rs => rs
		.select("Seen_At")
		.from("selfbot2_data", "First_Message_Sighting")
		.where("Normalized_Text = %s", key)
		.where("User_ID = %s", userId)
		.orderBy("Seen_At DESC")
		.limit(1)
		.single()
		.flat("Seen_At")
	);

	if (last && Date.now() - Number(last.valueOf()) < MIN_GAP) {
		return false;
	}

	const escape = (value: string) => `'${core.Query.escapeString(value)}'`;
	await core.Query.raw(`INSERT INTO selfbot2_data.First_Message_Sighting (Normalized_Text, User_ID, Channel) VALUES (${escape(key)}, ${escape(userId)}, ${escape(channelName)})`);
	return true;
};

/** Schluessel der Sichtung oder null, wenn die Nachricht nicht in die Kategorie passt */
export const sightingKey = (rule: NetworkBotRule, message: string, combined: string | null): string | null => {
	if (COMBINE_CATEGORIES.has(rule.category)) {
		const hit = Boolean(rule.pattern?.test(message)) || Boolean(combined && rule.pattern?.test(combined));
		if (!hit) {
			return null;
		}
	}
	else if (rule.category !== "vb" && rule.pattern && !rule.pattern.test(message)) {
		// "vb" prueft weiter unten selbst, gegen die normalisierte Nachricht ("streamerbeat com" ohne Punkt)
		return null;
	}

	const normalized = deobfuscate(message.toLowerCase()).trim();
	if (!normalized) {
		return null;
	}

	if (rule.category === "vb") {
		// Allowlist beachten ("check out twitch.tv/xyz" ist kein Viewbot-Seller, #tuffik1998, 24.08.2026) und nach
		// Domain statt Text gruppieren - Seller variieren den Wortlaut, der beworbene Dienst bleibt (30.08.2026)
		const domains = getUniqueDomains(collapseUnambiguousTlds(message));
		if (domains.length === 0 || domains.every(i => isAllowlistedDomain(i))) {
			return null;
		}

		return `vb::${domains.sort().join(",")}`.slice(0, 500);
	}

	// Normalized_Text ist VARCHAR(500) inkl. Praefix
	return `${rule.category}::${normalized.slice(0, 490)}`;
};

export const runNetworkBotCheck = async (context: ChatModuleEventMap["message"], rule: NetworkBotRule): Promise<void> => {
	const { channel, user, message, data, platform } = context;
	const userId = user.Twitch_ID;
	if (!userId || userId === platform.selfId || channel.Mode !== "Moderator") {
		return;
	}
	else if (isTrustedSender(rolesFromBadges(user.Name, data.badges))) {
		return;
	}

	const combineThis = COMBINE_CATEGORIES.has(rule.category);
	const mapKey = `${channel.ID}:${userId}`;
	const previous = lastMessages.get(mapKey);
	const combined = (previous && Date.now() - previous.at <= COMBINE_WINDOW) ? `${previous.text} ${message}` : null;

	// dc/sm bleiben auch fuer die zweite Nachricht in Betracht, alle anderen nur bei der allerersten
	if (!data.isFirstMessage && !(combineThis && combined)) {
		return;
	}
	if (combineThis) {
		lastMessages.set(mapKey, { text: message, at: Date.now() });
		if (lastMessages.size > 10_000) {
			lastMessages.clear();
		}
	}
	if (data.badges.length > 0) {
		return;
	}

	const key = sightingKey(rule, message, combined);
	if (!key || !await recordSighting(key, userId, channel.Name)) {
		return;
	}

	const channelCount = Number(await countChannels(rule, key, userId) ?? 0);
	if (channelCount < rule.minChannelsNewAccount) {
		return;
	}

	let threshold = rule.minChannelsDefault;
	if (channelCount < rule.minChannelsDefault) {
		const age = await accountAgeDays(userId, { byId: true });
		const isNewAccount = age !== null && age.ageDays * 86_400_000 <= NEW_ACCOUNT_MAX_AGE;
		threshold = (isNewAccount) ? rule.minChannelsNewAccount : rule.minChannelsDefault;
	}
	if (channelCount < threshold) {
		return;
	}

	console.warn(`[network-bot] ${rule.category}: ${user.Name} in #${channel.Name} - "${message}" (${channelCount} Channels, Schwelle ${threshold})`);
	await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), {
		reason: formatAutoBanReason(rule.reasonLabel, platform.selfName),
		publicReason: rule.reasonLabel,
		status: rule.category.toUpperCase()
	});
};

/** Fuer sb.modules.moderation.networkBot.getRule("vb") im debug-Command */
export { getRule } from "../utils/network-bot-rules.ts";
