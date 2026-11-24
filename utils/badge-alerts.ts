import type { Channel } from "../classes/channel.ts";
import { BADGES_URL, EMOTES_URL, type BadgeEntry, type BadgeRequirement, type BadgeWindow, type EmoteEntry } from "./streamdatabase.ts";

/**
 * Texte und Ziele der Badge-Meldungen (Crons badge-watch und event-watch). Pro Channel schaltet der Schalter badgeAlerts
 * { enabled, message } sie ein (ninou2, 13.11.2026: "command disabled by default ... add a custom message part"). Aus dem Live-Bot.
 */
export const MAX_PER_RUN = 40; // deutlich mehr auf einmal = vermutlich Umbau der Seite, nicht echte Neuzugaenge
export const CHUNK_LIMIT = 420; // Zeichen je Chat-Nachricht bei Sammelmeldungen
export const MAX_SEPARATE = 3; // mehr Zeitfenster auf einmal = eine Sammelmeldung

/** Neue Eintraege gegenueber dem bekannten Stand; known null = Erstlauf */
export const newItems = <T extends { key: string; }>(items: readonly T[], known: ReadonlySet<string> | null) => (known) ? items.filter(i => !known.has(i.key)) : [];

const detailOf = (extra: Pick<BadgeRequirement, "how" | "until"> | null | undefined) => [extra?.how, (extra?.until) ? `until ${extra.until}` : ""].filter(Boolean).join(", ");

export const formatBadge = (badge: BadgeEntry, custom = "", extra: BadgeRequirement | null = null) => {
	const detail = detailOf(extra);
	const text = `New global Twitch badge: ${badge.title}${(badge.description) ? ` - ${badge.description}` : ""}${(detail) ? ` [${detail}]` : ""} (${BADGES_URL})`;
	return (custom) ? `${text} ${custom}` : text;
};

export const formatEmote = (emote: EmoteEntry, custom = "") => {
	const text = `New global Twitch emote: ${emote.title} (${EMOTES_URL})`;
	return (custom) ? `${text} ${custom}` : text;
};

/** Mehrere neue auf einmal = eine Sammelmeldung (ninou2, 13.11.2026), bei Bedarf auf mehrere Nachrichten verteilt */
export const formatMany = (kind: "badge" | "emote", items: readonly (BadgeEntry | EmoteEntry)[], custom = "", events: ReadonlyMap<string, BadgeRequirement> = new Map()) => {
	const url = (kind === "emote") ? EMOTES_URL : BADGES_URL;
	const names = items.map((item) => {
		const detail = (kind === "badge") ? detailOf(events.get(item.key)) : "";
		return (detail) ? `${item.title} [${detail}]` : item.title;
	});
	const tail = ` (${url})${(custom) ? ` ${custom}` : ""}`;
	const messages: string[][] = [];
	let current: string[] = [];
	for (const name of names) {
		if (current.length > 0 && [...current, name].join(", ").length > CHUNK_LIMIT) {
			messages.push(current);
			current = [];
		}
		current.push(name);
	}
	if (current.length > 0) {
		messages.push(current);
	}

	return messages.map((chunk, i) => `New global Twitch ${kind}s${(messages.length > 1) ? ` (${i + 1}/${messages.length})` : ` (${items.length})`}: ${chunk.join(", ")}${(i === messages.length - 1) ? tail : ""}`);
};

const monthDay = (ms: number) => new Date(ms).toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** Gleiche Form wie der StreamDatabase-Tweet ("The event ends November 14, 2026 at 15:59. (UTC)"), damit badgeinfo [AVAILABLE!]/[ENDED!] setzt */
export const formatWindow = (window: BadgeWindow) => (
	`Twitch global badge now available: ${window.title}${(window.how) ? ` [${window.how}]` : ""}`
	+ `${(window.event && window.event.toLowerCase() !== window.title.toLowerCase()) ? ` (${window.event})` : ""}`
	+ ` The event ends ${monthDay(window.endMs)} at ${hhmm(window.endMs)}. (UTC)`
);

export const withCustom = (text: string, custom: string) => (custom) ? `${text} ${custom}` : text;

export type AlertTarget = { channel: Channel; message: string; };

/** Channels mit eingeschaltetem badgeAlerts, ausser Inactive */
export const enabledChannels = async (): Promise<AlertTarget[]> => {
	const result: AlertTarget[] = [];
	for (const channel of sb.Channel.data.values()) {
		if (channel.Platform.name !== "twitch" || channel.Mode === "Inactive") {
			continue;
		}

		const settings = await channel.getDataProperty("badgeAlerts");
		if (settings?.enabled) {
			result.push({ channel, message: (typeof settings.message === "string") ? settings.message : "" });
		}
	}

	return result;
};
