/**
 * Globale Twitch-Badges und -Emotes: Twitch-GQL (Badges) und streamdatabase.com (Badges, Emotes, Aktionen mit Zeitfenstern), dazu
 * Tweets ueber supinics Syndication-API (ninou2, 13.11.2026: "whenever a new badge/emote get added, post about it"). Die Seite liefert
 * die Liste serverseitig im __NEXT_DATA__-Block, kein Schluessel noetig. Aus dem Live-Bot (token/streamdatabase.js,
 * token/twitch-badges-gql.js). Die parse*-Funktionen sind rein und getestet.
 */
export const BADGES_URL = "https://www.streamdatabase.com/twitch/global-badges";
export const EMOTES_URL = "https://www.streamdatabase.com/twitch/global-emotes";
export const EVENTS_URL = "https://api.streamdatabase.com/events";
export const SUPINIC_TWEETS_URL = "https://supinic.com/api/twitter/syndication";
const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s;
const BROWSER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type BadgeEntry = { key: string; title: string; description: string; addedAt: string | null; };
export type EmoteEntry = { key: string; title: string; };
export type BadgeRequirement = { how: string; until: string | null; event: string | null; };
export type BadgeWindow = { key: string; setId: string; version: string; title: string; event: string | null; how: string; startMs: number; endMs: number; };
export type Tweet = { id: string; text: string; createdAt: string; };

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const nextData = (html: string): Json => {
	const match = NEXT_DATA.exec(String(html));
	if (!match) {
		throw new Error("__NEXT_DATA__ nicht gefunden");
	}

	return JSON.parse(match[1]) as Json;
};

/** HTML der Badge-Seite -> Badges, entfernte ausgelassen */
export const parseBadges = (html: string): BadgeEntry[] => {
	const list = nextData(html)?.props?.pageProps?.initialTwitchGlobalBadges as Json[] | undefined;
	if (!Array.isArray(list)) {
		throw new Error("Badge-Liste fehlt");
	}

	return list
		.filter(i => i?.current?.set_id && i.current.version?.id !== undefined && !i.removed)
		.map(i => ({
			key: `${i.current.set_id}:${i.current.version.id}`,
			title: String(i.current.version.title ?? i.current.set_id),
			description: String(i.current.version.description ?? ""),
			addedAt: i.added_at ?? i.added ?? null
		}));
};

/** HTML der Emote-Seite -> Emote-ID und Name */
export const parseEmotes = (html: string): EmoteEntry[] => {
	const list = nextData(html)?.props?.pageProps?.twitchGlobalEmotes as Json[] | undefined;
	if (!Array.isArray(list)) {
		throw new Error("Emote-Liste fehlt");
	}

	return list.filter(i => i?.current?.id && i.current.name && !i.removed).map(i => ({ key: String(i.current.id), title: String(i.current.name) }));
};

/** GQL-Antwort -> nur globale Badges (ohne Channel-Zuordnung), gleiche Schluessel wie die Seite ("set_id:version") */
export const parseGqlBadges = (body: unknown): BadgeEntry[] => {
	const list = (body as Json | null)?.data?.badges as Json[] | undefined;
	if (!Array.isArray(list)) {
		throw new Error("GQL: Badge-Liste fehlt");
	}

	return list
		.filter(i => i?.setID && i.version !== undefined && !i.user)
		.map(i => ({ key: `${i.setID}:${i.version}`, title: String(i.title ?? i.setID), description: String(i.description ?? ""), addedAt: null }));
};

const fetchPage = async (url: string) => {
	const response = await core.Got.get("Global")<string>({
		url,
		headers: { "User-Agent": BROWSER_AGENT },
		responseType: "text",
		timeout: { request: 30_000 }
	});
	if (!response.ok) {
		throw new Error(`streamdatabase: HTTP ${response.statusCode}`);
	}

	return response.body;
};

export const fetchGlobalBadges = async () => parseBadges(await fetchPage(BADGES_URL));
export const fetchGlobalEmotes = async () => parseEmotes(await fetchPage(EMOTES_URL));

/** Globale Badges direkt aus Twitch-GQL (oeffentliche Web-Client-ID, kein Login) */
export const fetchGqlBadges = async () => {
	const response = await core.Got.get("Global")<unknown>({
		url: "https://gql.twitch.tv/gql",
		method: "POST",
		headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
		json: { query: "query GlobalBadges { badges { setID version title description user { id } } }" },
		responseType: "json",
		timeout: { request: 20_000 }
	});
	if (!response.ok) {
		throw new Error(`twitch gql badges: HTTP ${response.statusCode}`);
	}

	return parseGqlBadges(response.body);
};

/** "watch 30 min / sub / gift a sub / cheer bits / TwitchCon ticket" aus den Verfuegbarkeitsangaben */
export const requirementOf = (availability: Json | null | undefined) => {
	const parts: string[] = [];
	if (availability?.watch) {
		parts.push((availability.watch_minutes) ? `watch ${availability.watch_minutes} min` : "watch");
	}
	if (availability?.subscription) {
		parts.push("sub");
	}
	if (availability?.subscription_gift) {
		parts.push("gift a sub");
	}
	if (availability?.bits) {
		parts.push("cheer bits");
	}
	if (availability?.twitchcon) {
		parts.push("TwitchCon ticket");
	}

	return parts.join(" / ");
};

/** Aktionen -> je Badge ("set_id:version") wie man es bekommt und bis wann */
export const parseEvents = (json: unknown): Map<string, BadgeRequirement> => {
	const result = new Map<string, BadgeRequirement>();
	for (const event of ((json as Json | null)?.data ?? []) as Json[]) {
		for (const badge of (event?.twitch_global_badges ?? []) as Json[]) {
			const key = (badge?.current?.set_id) ? `${badge.current.set_id}:${badge.current.version?.id}` : null;
			const availability = badge?.availability?.[0] as Json | undefined;
			if (key && availability) {
				result.set(key, { how: requirementOf(availability), until: availability.end_at_date ?? event.end_at_date ?? null, event: event.title ?? null });
			}
		}
	}

	return result;
};

const toMs = (date: string | undefined, time: unknown, fallbackTime: string) => {
	if (!date) {
		return null;
	}

	const ms = Date.parse(`${date}T${(/^\d{1,2}:\d{2}$/.test(String(time ?? ""))) ? String(time).padStart(5, "0") : fallbackTime}:00Z`);
	return (Number.isNaN(ms)) ? null : ms;
};

/** Zeitfenster aus den Aktionen (Zeiten als UTC; ohne Uhrzeit Start 00:00 und Ende 23:59) */
export const parseWindows = (json: unknown): BadgeWindow[] => {
	const windows: BadgeWindow[] = [];
	for (const event of ((json as Json | null)?.data ?? []) as Json[]) {
		if (event?.hidden) {
			continue;
		}

		for (const badge of (event?.twitch_global_badges ?? []) as Json[]) {
			const setId = badge?.current?.set_id as string | undefined;
			const version = badge?.current?.version?.id as unknown;
			if (!setId || version === undefined) {
				continue;
			}

			for (const availability of (badge.availability ?? []) as Json[]) {
				if (availability?.hidden) {
					continue;
				}

				const startMs = toMs(availability.start_at_date ?? event.start_at_date, availability.start_at_time ?? event.start_at_time, "00:00");
				const endMs = toMs(availability.end_at_date ?? event.end_at_date, availability.end_at_time ?? event.end_at_time, "23:59");
				if (startMs === null || endMs === null) {
					continue;
				}

				windows.push({
					key: `${setId}:${String(version)}|${startMs}|${endMs}`,
					setId,
					version: String(version),
					title: String(badge.current.version?.title ?? setId),
					event: (event.title) ? String(event.title).trim() : null,
					how: requirementOf(availability),
					startMs,
					endMs
				});
			}
		}
	}

	return windows;
};

export const activeWindows = (windows: readonly BadgeWindow[], now: number = Date.now()) => windows.filter(i => i.startMs <= now && now <= i.endMs);

const fetchEvents = async () => {
	const response = await core.Got.get("Global")<unknown>({ url: EVENTS_URL, headers: { "User-Agent": "selfbot-badge-watch" }, responseType: "json", timeout: { request: 20_000 } });
	if (!response.ok) {
		throw new Error(`streamdatabase events: HTTP ${response.statusCode}`);
	}

	return response.body;
};

export const fetchWindows = async () => parseWindows(await fetchEvents());
export const fetchBadgeEvents = async () => parseEvents(await fetchEvents());

/* ---------- Tweets (supinic.com) ---------- */

/** Syndication-Antwort -> Tweets, neueste zuerst, ohne den angehefteten */
export const parseTweets = (body: unknown): Tweet[] => {
	const timeline = (body as Json | null)?.data?.timeline as Json[] | undefined;
	if (!Array.isArray(timeline)) {
		throw new Error("Tweet-Liste fehlt");
	}

	return timeline
		.filter(i => i?.id_str && !i._probably_pinned)
		.map(i => ({
			id: String(i.id_str),
			text: String(i.full_text ?? i.text ?? "").replaceAll(/https?:\/\/t\.co\/\S+/g, "").replaceAll(/\s+/g, " ").trim(),
			createdAt: new Date(i.created_at).toISOString()
		}))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
};

/** Tweets eines beliebigen Accounts; unbekannter Account (404) = null */
export const fetchTweetsOf = async (account: string): Promise<Tweet[] | null> => {
	const response = await core.Got.get("Global")<unknown>({
		url: `${SUPINIC_TWEETS_URL}/${encodeURIComponent(account)}`,
		responseType: "json",
		timeout: { request: 20_000 }
	});
	if (response.statusCode === 404) {
		return null;
	}
	else if (!response.ok) {
		throw new Error(`supinic: HTTP ${response.statusCode}`);
	}

	return parseTweets(response.body);
};

/** "Twitch global badge added: X" / "... badge now available: X ..." / "... emote added: X" */
const GLOBAL_TWEET = /^Twitch global (?<kind>badge|emote)s? (?<what>added|now available|removed)\s*:\s*(?<rest>.+)$/i;
export const parseGlobalTweet = (text: string) => {
	const match = GLOBAL_TWEET.exec(text);
	return (match?.groups) ? { kind: match.groups.kind.toLowerCase(), what: match.groups.what.toLowerCase(), rest: match.groups.rest.trim() } : null;
};

/** "The event ends November 13, 2026 at 21:59. (UTC)" -> Zeitpunkt in ms, sonst null */
const EVENT_END = /ends?\s+(?<date>[A-Z][a-z]+ \d{1,2}, \d{4}) at (?<time>\d{1,2}:\d{2})\.?\s*\(UTC\)/i;
export const parseEventEnd = (text: string) => {
	const match = EVENT_END.exec(String(text));
	if (!match?.groups) {
		return null;
	}

	const ms = Date.parse(`${match.groups.date} ${match.groups.time} UTC`);
	return (Number.isNaN(ms)) ? null : ms;
};

/** "[AVAILABLE!]" solange das Zeitfenster laeuft, "[ENDED!]" danach (ninou2, 13.11.2026); ohne Endzeit null */
export const eventStatus = (text: string, now: number = Date.now()) => {
	const end = parseEventEnd(text);
	return (end === null) ? null : (now > end) ? "[ENDED!]" : "[AVAILABLE!]";
};
