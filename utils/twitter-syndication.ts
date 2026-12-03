/**
 * Tweets direkt von Twitters Einbettungs-Seite (syndication.twitter.com), ohne Schluessel: die Liste steht im
 * __NEXT_DATA__-Block. Frueher ueber supinics API, der darum gebeten hat, selbst zu scrapen (01.12.2026). Die Seite erlaubt
 * nur wenige Abrufe pro Zeitfenster; nach HTTP 429 wird bis x-rate-limit-reset gar nicht mehr angefragt.
 * Ohne Anmeldung liefert sie vor allem alte Tweets; TWITTER_BROWSER_COOKIE (.env) schickt eine Anmeldung mit, wie bei supinic.
 */
export const SYNDICATION_URL = "https://syndication.twitter.com/srv/timeline-profile/screen-name";
const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s;
const BROWSER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_PAUSE_MS = 15 * 60_000;

export type Tweet = { id: string; text: string; createdAt: string; };

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class TweetRateLimitError extends Error {
	constructor (until: number) {
		super(`twitter: Rate-Limit bis ${new Date(until).toISOString()}`);
		this.name = "TweetRateLimitError";
	}
}

/** HTML der Einbettungs-Seite -> Tweets, neueste zuerst */
export const parseTimeline = (html: string): Tweet[] => {
	const match = NEXT_DATA.exec(String(html));
	const entries = (match) ? (JSON.parse(match[1]) as Json)?.props?.pageProps?.timeline?.entries as Json[] | undefined : undefined;
	if (!Array.isArray(entries)) {
		throw new Error("Tweet-Liste fehlt");
	}

	return entries
		.map(i => i?.content?.tweet as Json | undefined)
		.filter((i): i is Json => Boolean(i?.id_str))
		.map(i => ({
			id: String(i.id_str),
			text: String(i.full_text ?? i.text ?? "").replaceAll(/https?:\/\/t\.co\/\S+/g, "").replaceAll(/\s+/g, " ").trim(),
			createdAt: new Date(i.created_at).toISOString()
		}))
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
};

let blockedUntil = 0;

/** Tweets eines beliebigen Accounts; unbekannter Account (404) = null */
export const fetchTweetsOf = async (account: string): Promise<Tweet[] | null> => {
	if (Date.now() < blockedUntil) {
		throw new TweetRateLimitError(blockedUntil);
	}

	const response = await core.Got.get("Global")<string>({
		url: `${SYNDICATION_URL}/${encodeURIComponent(account)}`,
		headers: {
			"User-Agent": BROWSER_AGENT,
			...(process.env.TWITTER_BROWSER_COOKIE && { Cookie: process.env.TWITTER_BROWSER_COOKIE })
		},
		responseType: "text",
		retry: { limit: 0 },
		timeout: { request: 20_000 }
	});
	if (response.statusCode === 429) {
		const reset = Number(response.headers["x-rate-limit-reset"]) * 1000;
		blockedUntil = (reset > Date.now()) ? reset : Date.now() + DEFAULT_PAUSE_MS;
		throw new TweetRateLimitError(blockedUntil);
	}
	else if (response.statusCode === 404) {
		return null;
	}
	else if (!response.ok) {
		throw new Error(`twitter: HTTP ${response.statusCode}`);
	}

	return parseTimeline(response.body);
};
