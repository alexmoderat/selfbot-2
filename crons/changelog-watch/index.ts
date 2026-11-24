import { defineCron } from "../../classes/cron.ts";
import { FEED_URL, MAX_NEW_PER_RUN, enabledChannels, formatChangelog, newEntries, parseFeed } from "../../utils/changelog.ts";

/**
 * Meldet neue Eintraege des Twitch-Developer-Changelogs (RSS) im Chat der Channels, die es eingeschaltet haben (changelogalerts).
 * Der bekannte Stand liegt im Cache; der erste Lauf merkt sich nur den Stand und meldet nichts.
 */
const STATE_KEY = "changelog-watch:known";
const STATE_TTL = 365 * 86_400_000;
const KEEP = 400;

export default defineCron({
	name: "changelog-watch",
	expression: "0 */15 * * * *",
	description: "Announces new entries of the Twitch developer changelog in channels that turned it on.",
	code: async function changelogWatch () {
		const response = await core.Got.get("Global")<string>({
			url: FEED_URL,
			headers: { "User-Agent": "Mozilla/5.0 (compatible; selfbot-changelog-watch)" },
			responseType: "text",
			timeout: { request: 30_000 }
		}).catch(() => null);
		if (!response?.ok) {
			console.warn(`[changelog-watch] Feed nicht abrufbar${(response) ? ` (HTTP ${response.statusCode})` : ""}`);
			return;
		}

		const entries = parseFeed(response.body);
		if (entries.length === 0) {
			console.warn("[changelog-watch] Feed ohne Eintraege - uebersprungen");
			return;
		}

		const stored = await core.Cache.getByPrefix(STATE_KEY).catch(() => null) as unknown;
		const known = (Array.isArray(stored)) ? new Set(stored.map(String)) : null;
		const fresh = newEntries(entries, known);
		await core.Cache.setByPrefix(STATE_KEY, entries.slice(0, KEEP).map(i => i.key), { expiry: STATE_TTL });
		if (fresh.length === 0) {
			return;
		}
		else if (fresh.length > MAX_NEW_PER_RUN) {
			console.warn(`[changelog-watch] ${fresh.length} neue Eintraege auf einmal, uebersprungen (Feed umgebaut?)`);
			return;
		}

		const targets = await enabledChannels();
		console.log(`[changelog-watch] ${fresh.length} neu (${fresh.map(i => i.title).join(", ")}) -> ${targets.length} Channel(s)`);
		for (const entry of fresh) {
			for (const { channel, message } of targets) {
				await channel.send(formatChangelog(entry, message)).catch(() => {});
			}
		}
	}
});
