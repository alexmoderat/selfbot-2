import { defineCron } from "../../classes/cron.ts";
import { MAX_SEPARATE, enabledChannels, formatWindow, withCustom } from "../../utils/badge-alerts.ts";
import { markAnnounced, recordRecent, wasAnnounced } from "../../utils/badge-history.ts";
import { BADGES_URL, activeWindows, fetchWindows } from "../../utils/streamdatabase.ts";
import { cleanTimes, subscriberGroups } from "../../utils/tweet-notify.ts";

/**
 * Meldet, wenn ein Zeitfenster fuer ein globales Badge beginnt oder neu eingetragen wird (alexmoderat, 14.11.2026, nachdem der
 * Tweet-Weg wegen supinics 503 ausfiel; ninou2, 13.11.2026: "once the clock hit 23:00 a message post in the chat that badge is
 * live to claim"). Quelle sind die Aktionen von StreamDatabase mit Start- und Endzeit, kein Twitter. Gleicher Schalter und Zusatztext
 * wie badge-watch. Der erste Lauf merkt sich nur, was gerade aktiv ist.
 */
const STATE_KEY = "event-watch:active";
const STATE_TTL = 30 * 86_400_000;
const TWEET_ACCOUNT = "streamdatabase";

export const formatSubscriberAlert = (users: readonly string[], text: string, custom: string) => withCustom(`${users.map(i => `@${i}`).join(" ")} — @StreamDatabase: ${text}`, custom);

export const runEventWatch = async () => {
	const windows = await fetchWindows();
	const active = activeWindows(windows);
	const stored = await core.Cache.getByPrefix(STATE_KEY).catch(() => null) as unknown;
	const before = (Array.isArray(stored)) ? new Set(stored.map(String)) : null;
	await core.Cache.setByPrefix(STATE_KEY, active.map(i => i.key), { expiry: STATE_TTL });
	if (!before) {
		console.log(`[event-watch] Erstlauf, ${active.length} aktive Fenster gemerkt`);
		return 0;
	}

	// Pro Badge und Tag nur eine Meldung, egal ob Tweet oder Aktionen sie zuerst melden (Marker teilt sich badge-watch)
	const today = new Date().toISOString().slice(0, 10);
	const fresh = [];
	for (const window of active.filter(i => !before.has(i.key))) {
		const marker = `avail:badge:${window.title.toLowerCase()}:${today}`;
		if (await wasAnnounced(marker).catch(() => false)) {
			console.log(`[event-watch] ${window.title}: schon gemeldet`);
			continue;
		}

		await markAnnounced(marker).catch(() => {});
		fresh.push(window);
	}
	if (fresh.length === 0) {
		return 0;
	}

	await recordRecent("tweet", fresh.map(i => ({ title: formatWindow(i), link: BADGES_URL }))).catch((e: unknown) => console.warn("[event-watch] Verlauf", e));

	const targets = await enabledChannels();
	const texts = (fresh.length <= MAX_SEPARATE)
		? fresh.map(formatWindow)
		: [`${fresh.length} global Twitch badges now available: ${fresh.map(i => i.title).join(", ")} (${BADGES_URL})`];
	console.log(`[event-watch] ${fresh.map(i => i.title).join(", ")} -> ${targets.length} Channel(s)`);

	// Tweet-Notify-Abonnenten (eigener Text, Anzahl) bekommen die Meldung wie einen Tweet; in deren Channels entfaellt der Badge-Alert-Text
	const subscribers = await subscriberGroups(TWEET_ACCOUNT).catch((e: unknown) => {
		console.warn("[event-watch] Tweet-Notify-Abonnenten", e);
		return [];
	});
	const handled = new Set(subscribers.map(i => i.channel.ID));
	for (const { channel, message, times, users } of subscribers) {
		for (let n = 0; n < cleanTimes(times); n++) {
			for (const text of texts) {
				await channel.send(formatSubscriberAlert(users, text, message)).catch(() => {});
			}
		}
	}
	for (const { channel, message } of targets) {
		if (handled.has(channel.ID)) {
			continue;
		}

		for (const text of texts) {
			await channel.send(withCustom(text, message)).catch(() => {});
		}
	}

	return fresh.length;
};

export default defineCron({
	name: "event-watch",
	// Jede Minute kurz nach :00, damit die Meldung zur vollen Minute des Fensterbeginns kommt (ninou2, 15.11.2026)
	expression: "1 * * * * *",
	description: "Announces when a time window for a global Twitch badge starts (data from streamdatabase.com events), same toggle as the badge alerts.",
	code: async function eventWatch () {
		await runEventWatch().catch((e: unknown) => console.warn("[event-watch]", e));
	}
});
