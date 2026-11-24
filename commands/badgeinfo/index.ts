import { declare } from "../../classes/command.ts";
import { getRecent, type RecentEntry, type RecentKind } from "../../utils/badge-history.ts";
import { fmtLengthShort } from "../../utils/streamer-streak.ts";
import { eventStatus } from "../../utils/streamdatabase.ts";

/**
 * Die zuletzt gemeldeten globalen Twitch-Badges und -Emotes noch einmal ausgeben (ninou2, 13.11.2026: "command should be !bi !badgeinfo",
 * "if you only type !bi the bot only post the latest (only 1) info", "!bi 3 -> the latest 3 infos he got from the database"). Badges,
 * Emotes und Verfuegbarkeits-Meldungen gemeinsam, neueste zuerst. Aus dem Live-Bot.
 */
export const MAX_COUNT = 5;

type Entry = RecentEntry & { kind: RecentKind; };

export const parseCount = (args: readonly string[]) => {
	const n = Number.parseInt(args[0] ?? "1", 10);
	return (Number.isNaN(n)) ? 1 : Math.min(MAX_COUNT, Math.max(1, n));
};

/** Alle Verlaeufe zusammenfuehren, neueste zuerst (bei gleicher Zeit bleibt die gespeicherte Reihenfolge) */
export const mergeRecent = (badges: readonly RecentEntry[], emotes: readonly RecentEntry[], count: number, tweets: readonly RecentEntry[] = []): Entry[] => (
	[...badges.map(i => ({ ...i, kind: "badge" as const })), ...emotes.map(i => ({ ...i, kind: "emote" as const })), ...tweets.map(i => ({ ...i, kind: "tweet" as const }))]
		.map((entry, index) => ({ entry, index }))
		.sort((a, b) => Date.parse(b.entry.at) - Date.parse(a.entry.at) || a.index - b.index)
		.slice(0, count)
		.map(i => i.entry)
);

const agoOf = (entry: RecentEntry, now: number = Date.now()) => `${fmtLengthShort(now - Date.parse(entry.at))} ago`;

const TWEET_TEXT_LIMIT = 200;
// [ENDED!] / [AVAILABLE!] hinter dem Text, je nach Ende des Zeitfensters (ninou2, 13.11.2026)
const describeTweet = (entry: RecentEntry, now: number) => {
	const status = eventStatus(entry.title, now);
	const text = (entry.title.length > TWEET_TEXT_LIMIT) ? `${entry.title.slice(0, TWEET_TEXT_LIMIT - 1)}…` : entry.title;
	return `${text}${(status) ? ` ${status}` : ""} ${entry.link ?? ""} (${agoOf(entry, now)})`.replace(/\s+\(/, " (");
};

const describeFull = (entry: Entry, now: number) => {
	if (entry.kind === "tweet") {
		return describeTweet(entry, now);
	}

	const detail = [entry.how, (entry.until) ? `until ${entry.until}` : ""].filter(Boolean).join(", ");
	const text = (entry.kind === "badge" && entry.description) ? `${entry.title} - ${entry.description}` : entry.title;
	return `${text}${(detail) ? ` [${detail}]` : ""} (${agoOf(entry, now)})`;
};

export const formatRecent = (entries: readonly Entry[], now: number = Date.now()) => (
	(entries.length === 1)
		? `Last global Twitch ${(entries[0].kind === "tweet") ? "info" : entries[0].kind}: ${describeFull(entries[0], now)}`
		: `Last ${entries.length} global Twitch infos: ${entries.map(i => describeFull(i, now)).join(" | ")}`
);

export default declare({
	Name: "badgeinfo",
	Aliases: ["bi", "badgein"],
	Cooldown: 5000,
	Description: `Posts the last 1-${MAX_COUNT} global Twitch badges and emotes the bot noticed (data from streamdatabase.com). Without a number only the latest one.`,
	Usage: `badgeinfo [1-${MAX_COUNT}]`,
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function badgeinfo (context, ...args) {
		const count = parseCount(args);
		const [badges, emotes, tweets] = await Promise.all([getRecent("badge", count), getRecent("emote", count), getRecent("tweet", count)]);
		const entries = mergeRecent(badges, emotes, count, tweets);
		if (entries.length === 0) {
			return { reply: `@${context.displayName}, no global Twitch badges or emotes recorded yet.` };
		}

		return { reply: `@${context.displayName}, ${formatRecent(entries)}` };
	},
	Dynamic_Description: null
});
