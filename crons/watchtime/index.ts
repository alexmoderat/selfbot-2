import { setTimeout as sleep } from "node:timers/promises";
import { defineCron } from "../../classes/cron.ts";
import { addWatchtime, isKnownBot } from "../../singletons/channel-stats.ts";
import { fetchChatters } from "../../utils/twitch-lists.ts";

/**
 * Schreibt allen Chattern alle 5 Minuten Watchtime gut (live) bzw. Offline-Chat-Zeit (offline), aus sb-v2.
 * Quelle: Helix-Chatterliste (nur wo der Bot moddet), Bots (known_bots + TwitchInsights) zaehlen nicht.
 */
const MINUTES_PER_TICK = 5;
const CHANNEL_DELAY = 300; // Rate-Limit schonen

export default defineCron({
	name: "watchtime",
	expression: "0 */5 * * * *",
	description: "Credits all chatters with 5 minutes of watchtime (or offline chat time) every 5 minutes.",
	code: async function watchtime () {
		const platform = sb.Platform.getAsserted("twitch");
		for (const channel of sb.Channel.getJoinableForPlatform(platform)) {
			if (!channel.Specific_ID) {
				continue;
			}

			try {
				const result = await fetchChatters(channel.Specific_ID, platform.selfId);
				if (result.forbidden || result.users.length === 0) {
					continue;
				}

				const ids = [];
				for (const user of result.users) {
					if (!await isKnownBot(user.login)) {
						ids.push({ id: user.id, login: user.login.toLowerCase() });
					}
				}

				const live = (await channel.isLive()) === true;
				await addWatchtime(channel, ids, MINUTES_PER_TICK, live);
				console.log(`[watchtime] #${channel.Name} (${(live) ? "live" : "offline"}): +${MINUTES_PER_TICK} min fuer ${ids.length} User`);
			}
			catch (e) {
				console.warn(`[watchtime] Fehler in #${channel.Name}`, e);
			}

			await sleep(CHANNEL_DELAY);
		}
	}
});

