import { defineCron } from "../../classes/cron.ts";
import { MAX_PER_RUN, enabledChannels, formatBadge, formatEmote, formatMany, newItems, type AlertTarget } from "../../utils/badge-alerts.ts";
import { markAnnounced, recordRecent, wasAnnounced } from "../../utils/badge-history.ts";
import { fetchBadgeEvents, fetchGlobalBadges, fetchGlobalEmotes, fetchGqlBadges, type BadgeEntry, type EmoteEntry } from "../../utils/streamdatabase.ts";

/**
 * Meldet neue globale Twitch-Badges und Emotes in den Channels, die es eingeschaltet haben (ninou2, 13.11.2026: "command disabled by
 * default ... add a custom message part"). Bekannte Eintraege liegen im Cache; der erste Lauf merkt sich nur den Stand und meldet nichts.
 */
const STATE_TTL = 365 * 86_400_000;

type Source = { kind: "badge" | "emote"; stateKey: string; fetch: () => Promise<(BadgeEntry | EmoteEntry)[]>; };
const SOURCES: Source[] = [
	// Badges zuerst direkt von Twitch (GQL), faellt das aus, die StreamDatabase-Seite
	{ kind: "badge", stateKey: "badge-watch:known", fetch: async () => await fetchGqlBadges().catch((e: unknown) => {
		console.warn(`[badge-watch] GQL: ${(e instanceof Error) ? e.message : String(e)}, nehme StreamDatabase`);
		return fetchGlobalBadges();
	}) },
	{ kind: "emote", stateKey: "badge-watch:known-emotes", fetch: fetchGlobalEmotes }
];

const runSource = async (source: Source, getTargets: () => Promise<AlertTarget[]>) => {
	const items = await source.fetch();
	const stored = await core.Cache.getByPrefix(source.stateKey).catch(() => null) as unknown;
	const known = (Array.isArray(stored)) ? new Set(stored.map(String)) : null;
	const fresh = newItems(items, known);
	await core.Cache.setByPrefix(source.stateKey, items.map(i => i.key), { expiry: STATE_TTL });
	console.log(`[badge-watch] ${source.kind}s: ${items.length} bekannt, ${fresh.length} neu${(known) ? "" : " (Erstlauf, nur Stand gemerkt)"}`);
	if (fresh.length === 0) {
		return 0;
	}
	else if (fresh.length > MAX_PER_RUN) {
		console.warn(`[badge-watch] ${fresh.length} neue ${source.kind}s auf einmal, uebersprungen (Seite umgebaut?)`);
		return 0;
	}

	const targets = await getTargets();
	// Wie/bis wann (nur Badges); faellt die Aktionen-Seite aus, kommt die Meldung ohne diese Angaben
	const events = (source.kind === "badge") ? await fetchBadgeEvents().catch(() => new Map()) : new Map();
	// Verlauf fuer badgeinfo, auch wenn gerade kein Channel den Alert eingeschaltet hat
	await recordRecent(source.kind, fresh.map(i => ({
		title: i.title,
		description: (source.kind === "badge") ? (i as BadgeEntry).description : "",
		...(events.get(i.key) ?? {})
	}))).catch((e: unknown) => console.warn("[badge-watch] Verlauf", e));

	// Was der Tweet-/Aktionen-Weg schon gemeldet hat, nicht noch einmal melden (und umgekehrt)
	const toSend: (BadgeEntry | EmoteEntry)[] = [];
	for (const item of fresh) {
		const marker = `added:${source.kind}:${item.title.toLowerCase()}`;
		const already = await wasAnnounced(marker).catch(() => false);
		console.log(`[badge-watch] Neues ${source.kind}: ${item.key} - ${item.title} -> ${(already) ? "schon gemeldet" : `${targets.length} Channel(s)`}`);
		if (!already) {
			toSend.push(item);
			await markAnnounced(marker).catch(() => {});
		}
	}

	for (const { channel, message } of targets) {
		if (toSend.length === 0) {
			break;
		}

		const texts = (toSend.length === 1)
			? [(source.kind === "emote") ? formatEmote(toSend[0], message) : formatBadge(toSend[0] as BadgeEntry, message, events.get(toSend[0].key) ?? null)]
			: formatMany(source.kind, toSend, message, events);
		for (const text of texts) {
			await channel.send(text).catch(() => {});
		}
	}

	return fresh.length;
};

export const runBadgeWatch = async () => {
	// Channel-Liste nur holen, wenn es etwas zu melden gibt; der Stand wird in jedem Fall gemerkt
	let cached: AlertTarget[] | null = null;
	const getTargets = async () => (cached ??= await enabledChannels());
	let total = 0;
	for (const source of SOURCES) {
		// Eine Quelle darf ausfallen, ohne die andere zu blockieren
		total += await runSource(source, getTargets).catch((e: unknown) => {
			console.warn(`[badge-watch] ${source.kind}: ${(e instanceof Error) ? e.message : String(e)}`);
			return 0;
		});
	}

	return total;
};

export default defineCron({
	name: "badge-watch",
	// Alle 3 Minuten (ninou2, 13.11.2026)
	expression: "0 */3 * * * *",
	description: "Announces new global Twitch badges (Twitch GQL, fallback streamdatabase.com) and emotes (streamdatabase.com) in channels that turned it on.",
	code: async function badgeWatch () {
		await runBadgeWatch().catch((e: unknown) => console.warn("[badge-watch]", e));
	}
});
