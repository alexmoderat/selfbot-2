import { defineCron } from "../../classes/cron.ts";
import { checkAccount, formatTweetAlert, subscriberGroups } from "../../utils/tweet-notify.ts";
import type { Tweet } from "../../utils/streamdatabase.ts";

/**
 * Prueft die per tweetnotify eingetragenen X/Twitter-Accounts auf neue Tweets (ninou2, 13.11.2026) und pingt die Abonnenten im
 * jeweiligen Channel mit dem Link. Ein Abruf je Account, nacheinander mit kleiner Pause (supinic.com schonen).
 */
const PAUSE_MS = 1500;

const announce = async (account: string, tweet: Tweet) => {
	const groups = await subscriberGroups(account);
	for (const { channel, message, times, users } of groups) {
		for (let i = 0; i < times; i++) {
			await channel.send(formatTweetAlert(users, account, tweet, message)).catch((e: unknown) => console.warn(`[tweet-notify] #${channel.Name}`, e));
		}
	}

	console.log(`[tweet-notify] @${account}: ${tweet.id} -> ${groups.length} Meldung(en)`);
};

export const runTweetNotify = async () => {
	const accounts = await core.Query.getRecordset<string[]>(rs => rs.select("DISTINCT Account").from("selfbot2_data", "Tweet_Notify").flat("Account"));
	let sent = 0;
	for (const account of accounts) {
		try {
			const { fresh, firstRun } = await checkAccount(account);
			if (firstRun) {
				console.log(`[tweet-notify] @${account}: Erstlauf, Stand gemerkt`);
			}

			for (const tweet of fresh.slice(-3)) {
				await announce(account, tweet);
				sent++;
			}
		}
		catch (e) {
			const message = (e instanceof Error) ? e.message : String(e);
			console.warn(`[tweet-notify] @${account}: ${message}`);
			// Faellt supinics API aus (HTTP 5xx), den Rest dieses Laufs nicht auch noch anfragen
			if (/HTTP 5\d\d/.test(message)) {
				console.warn("[tweet-notify] API nicht erreichbar, Rest dieses Laufs uebersprungen");
				break;
			}
		}

		await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
	}

	return sent;
};

export default defineCron({
	name: "tweet-notify",
	expression: "15 */2 * * * *",
	description: "Pings subscribers with the link when a tracked X/Twitter account posts a new tweet.",
	code: async function tweetNotify () {
		await runTweetNotify().catch((e: unknown) => console.warn("[tweet-notify]", e));
	}
});
