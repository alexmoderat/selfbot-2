import type { Channel } from "../classes/channel.ts";

/**
 * Twitch-Developer-Changelog (ninou2/alexmoderat, 24.11.2026: Meldung im Chat wie NotedBot "Developer Changelog has been updated").
 * Quelle ist der offizielle RSS-Feed; pro neuem Eintrag (ein Datum) eine Meldung mit Auszug und Link, in Channels mit eingeschaltetem
 * changelogAlerts { enabled, message }. Reine Teile hier, der Abruf steckt im Cron changelog-watch.
 */
export const FEED_URL = "https://dev.twitch.tv/docs/rss/change-log.xml";
export const MAX_NEW_PER_RUN = 3; // mehr auf einmal = vermutlich Umbau des Feeds, nicht echte Neuzugaenge
export const SUMMARY_LENGTH = 180;

export type ChangelogEntry = { key: string; title: string; link: string; summary: string; };

const decode = (text: string) => text
	.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", "\"").replaceAll("&#39;", "'").replaceAll("&amp;", "&");

// Entfernte Link-Tags hinterlassen Leerzeichen vor Satzzeichen ("Begin , Progress"): wieder zusammenziehen
const plain = (html: string) => decode(html).replaceAll(/<[^>]+>/g, " ").replaceAll(/\s+/g, " ").replaceAll(/\s+([,.;:!?])/g, "$1").trim();

const tagOf = (block: string, tag: string) => {
	const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(block);
	return (match) ? match[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() : "";
};

/** Kurzer Auszug: erster Satz, sonst auf die Laenge gekuerzt */
export const excerpt = (text: string, length = SUMMARY_LENGTH) => {
	const clean = text.replaceAll(/\s+/g, " ").trim();
	const sentence = /^.{20,}?[.!?](?=\s|$)/.exec(clean)?.[0] ?? clean;
	return (sentence.length > length) ? `${sentence.slice(0, length - 1).trimEnd()}…` : sentence;
};

/** Eintraege des Feeds, neueste zuerst (Reihenfolge des Feeds); der Schluessel ist die GUID */
export const parseFeed = (xml: string): ChangelogEntry[] => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => {
	const block = match[1];
	const link = plain(tagOf(block, "link"));
	return {
		key: plain(tagOf(block, "guid")) || link,
		title: plain(tagOf(block, "title")),
		link,
		summary: excerpt(plain(tagOf(block, "description")))
	};
}).filter(i => i.key && i.title);

/** Neue Eintraege gegenueber dem bekannten Stand (aelteste zuerst); known null = Erstlauf */
export const newEntries = (entries: readonly ChangelogEntry[], known: ReadonlySet<string> | null) => (
	(known) ? entries.filter(i => !known.has(i.key)).reverse() : []
);

export const formatChangelog = (entry: ChangelogEntry, custom = "") => {
	const text = `Twitch Developer ${entry.title}${(entry.summary) ? `: ${entry.summary}` : ""} ${entry.link}`;
	return (custom) ? `${text} ${custom}` : text;
};

export type ChangelogTarget = { channel: Channel; message: string; };

/** Channels mit eingeschaltetem changelogAlerts, ausser Inactive */
export const enabledChannels = async (): Promise<ChangelogTarget[]> => {
	const result: ChangelogTarget[] = [];
	for (const channel of sb.Channel.data.values()) {
		if (channel.Platform.name !== "twitch" || channel.Mode === "Inactive") {
			continue;
		}

		const settings = await channel.getDataProperty("changelogAlerts");
		if (settings?.enabled) {
			result.push({ channel, message: (typeof settings.message === "string") ? settings.message : "" });
		}
	}

	return result;
};
