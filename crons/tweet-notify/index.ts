import { defineCron } from "../../classes/cron.ts";
import { checkAccount, formatTweetAlert, nextBatch, subscriberGroups } from "../../utils/tweet-notify.ts";
import { TweetRateLimitError, type Tweet } from "../../utils/twitter-syndication.ts";
import { recordUse } from "../../utils/notify-use.ts";

/**
 * Prueft die per tweetnotify eingetragenen X/Twitter-Accounts auf neue Tweets (ninou2, 13.11.2026) und pingt die Abonnenten im
 * jeweiligen Channel mit dem Link. Ein Abruf je Account, nacheinander mit kleiner Pause, je Lauf nur
 * wenige Accounts reihum: Twitter erlaubt etwa 30 Abrufe je 15 Minuten.
 */
const PAUSE_MS = 1500;
const ACCOUNTS_PER_RUN = 3;
let cursor = 0;

const announce = async (account: string, tweet: Tweet) => {
	const groups = await subscriberGroups(account);
	for (const { channel, message, times, enabled, users, ids } of groups) {
		// auf OFF: keine Meldung, die uses laufen weiter (ninou2, 03.12.2026)
		for (let i = 0; enabled && i < times; i++) {
			await channel.send(formatTweetAlert(users, account, tweet, message)).catch((e: unknown) => console.warn(`[tweet-notify] #${channel.Name}`, e));
		}
		// "uses" im Dashboard: je Tweet 1, egal wie oft wiederholt (ninou2, 03.12.2026)
		for (const id of ids) {
			await recordUse("tweet", channel.ID, id, account, `${tweet.text}\nhttps://x.com/${account}/status/${tweet.id}`.trim());
		}
	}

	console.log(`[tweet-notify] @${account}: ${tweet.id} -> ${groups.length} Meldung(en)`);
};

export const runTweetNotify = async () => {
	const accounts = await core.Query.getRecordset<string[]>(rs => rs.select("DISTINCT Account").from("selfbot2_data", "Tweet_Notify").orderBy("Account ASC").flat("Account"));
	let sent = 0;
	for (const account of nextBatch(accounts, cursor, ACCOUNTS_PER_RUN)) {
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
			// Rate-Limit oder Twitter-Ausfall: Rest dieses Laufs nicht auch noch anfragen, Account bleibt als naechster dran
			if (e instanceof TweetRateLimitError || /HTTP 5\d\d/.test(message)) {
				break;
			}
		}

		cursor = (cursor + 1) % accounts.length;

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
