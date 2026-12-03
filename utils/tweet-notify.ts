import type { Channel } from "../classes/channel.ts";
import type { User } from "../classes/user.ts";
import { fmtLengthShort } from "./streamer-streak.ts";
import { fetchTweetsOf, type Tweet } from "./twitter-syndication.ts";

/**
 * Tweet-Alarme (ninou2, 13.11.2026: "a twitter command, just like the title and live notifications ... track tweets by people ...
 * post the link of the tweet"). Daten direkt von Twitter, siehe utils/twitter-syndication.ts. Aus dem Live-Bot.
 */
export const HANDLE = /^[a-z0-9_]{1,15}$/i;
export const MAX_AGE_MS = 3 * 3_600_000; // aeltere Tweets nach verlorenem Stand nicht noch einmal melden
export const TEXT_LIMIT = 160;
export const MAX_MESSAGE = 200;
// Wie oft die Meldung gepostet wird, 1-5 (ninou2, 13.11.2026)
export const MAX_TIMES = 5;

export const cleanHandle = (input: string | null | undefined) => String(input ?? "")
	.toLowerCase()
	.replace(/^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\//, "")
	.replace(/[/?].*$/, "")
	.replace(/^[@#]+/, "")
	.trim();

/** Retweets ("RT @...") und Antworten ("@...") sind keine eigenen Tweets */
export const isStandalone = (tweet: Pick<Tweet, "text">) => !/^RT @/.test(tweet.text) && !tweet.text.startsWith("@");

/** Alter des Tweets in Klammern (ninou2, 14.11.2026): "[11min ago]" */
export const agoTag = (createdAt: string, now: number = Date.now()) => {
	const ms = now - Date.parse(createdAt);
	if (Number.isNaN(ms)) {
		return "";
	}

	return (ms < 60_000) ? "[just now]" : `[${fmtLengthShort(ms)} ago]`;
};

/** custom: eigener Zusatztext der Abonnenten (ninou2, 13.11.2026) */
export const formatTweetAlert = (users: readonly string[], account: string, tweet: Tweet, custom = "", now: number = Date.now()) => {
	const text = (tweet.text.length > TEXT_LIMIT) ? `${tweet.text.slice(0, TEXT_LIMIT - 1)}…` : tweet.text;
	const age = (tweet.createdAt) ? agoTag(tweet.createdAt, now) : "";
	const base = `${users.map(i => `@${i}`).join(" ")} — @${account} tweeted${(text) ? `: ${text}` : ""}${(age) ? ` ${age}` : ""} https://x.com/${account}/status/${tweet.id}`;
	return (custom) ? `${base} ${custom}` : base;
};

export const cleanTimes = (input: unknown) => {
	const n = Number.parseInt(String(input ?? "1"), 10);
	return (Number.isNaN(n)) ? 1 : Math.min(MAX_TIMES, Math.max(1, n));
};

export const cleanMessage = (input: unknown) => String(input ?? "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_MESSAGE);

/** Neue Tweets gegenueber dem gemerkten Stand (null = Erstlauf, nichts melden), aelteste zuerst */
export const freshTweets = (tweets: readonly Tweet[], seen: ReadonlySet<string> | null, now: number = Date.now()) => (
	(seen) ? tweets.filter(i => !seen.has(i.id) && isStandalone(i) && now - Date.parse(i.createdAt) < MAX_AGE_MS).reverse() : []
);

/** Reihum hoechstens "count" Accounts ab "cursor" - haelt die Abrufe unter dem Limit der Twitter-Seite */
export const nextBatch = <T>(list: readonly T[], cursor: number, count: number) => {
	const size = Math.min(count, list.length);
	return Array.from({ length: size }, (_, i) => list[(cursor + i) % list.length]);
};

export const checkAccount = async (account: string) => {
	const tweets = (await fetchTweetsOf(account)) ?? [];
	const key = `tweet-notify:seen:${account}`;
	const stored = await core.Cache.getByPrefix(key).catch(() => null) as unknown;
	const seen = (Array.isArray(stored)) ? new Set(stored.map(String)) : null;
	await core.Cache.setByPrefix(key, tweets.map(i => i.id).slice(0, 60), { expiry: 60 * 86_400_000 });
	return { tweets, fresh: freshTweets(tweets, seen), firstRun: !seen };
};

/** null = gerade nicht pruefbar (Rate-Limit, Twitter nicht erreichbar) */
export const accountExists = async (account: string) => {
	if (!HANDLE.test(account)) {
		return false;
	}

	// Unbekannte Accounts liefern 200 mit leerer Liste, ein Konto ohne oeffentliche Tweets ist damit nicht abonnierbar
	try {
		const tweets = await fetchTweetsOf(account);
		return Array.isArray(tweets) && tweets.length > 0;
	}
	catch (e) {
		console.warn(`[tweet-notify] @${account} nicht pruefbar: ${(e instanceof Error) ? e.message : String(e)}`);
		return null;
	}
};

/**
 * Alarme werden immer im EIGENEN Channel der Person gepostet, auch wenn der Befehl in einem fremden Chat eingegeben wurde
 * (ninou2, 14.11.2026). Null = Bot nicht im eigenen Channel.
 */
export const homeChannel = (user: Pick<User, "Name">): Channel | null => {
	const channel = sb.Channel.get(String(user.Name), sb.Platform.getAsserted("twitch"));
	return (channel && channel.Mode !== "Inactive") ? channel : null;
};

export type TweetSubscriberGroup = { channel: Channel; message: string; times: number; enabled: boolean; users: string[]; ids: number[]; };

/** Abonnenten eines Accounts, je Channel/Text/Anzahl gruppiert (gleiche Texte werden zusammen angepingt) */
export const subscriberGroups = async (account: string): Promise<TweetSubscriberGroup[]> => {
	const rows = await core.Query.getRecordset<{ Channel: number; User_Alias: number; Message: string | null; Times: number; Enabled: boolean; }[]>(rs => rs
		.select("Channel", "User_Alias", "Message", "Times", "Enabled")
		.from("selfbot2_data", "Tweet_Notify")
		.where("Account = %s", account)
	);

	const groups = new Map<string, TweetSubscriberGroup>();
	for (const row of rows) {
		const user = await sb.User.get(row.User_Alias);
		const channel = sb.Channel.get(row.Channel);
		if (!user || !channel || channel.Mode === "Inactive") {
			continue;
		}

		const times = cleanTimes(row.Times);
		const enabled = Boolean(row.Enabled);
		const key = `${row.Channel}\u0000${row.Message ?? ""}\u0000${times}\u0000${enabled}`;
		const group = groups.get(key) ?? { channel, message: row.Message ?? "", times, enabled, users: [], ids: [] };
		group.ids.push(Number(row.User_Alias));
		group.users.push(user.Name);
		groups.set(key, group);
	}

	return [...groups.values()];
};
