import { declare } from "../../classes/command.ts";
import { listOrLink } from "../../utils/list-reply.ts";
import { HANDLE, MAX_MESSAGE, MAX_TIMES, accountExists, cleanHandle, cleanMessage, cleanTimes, homeChannel } from "../../utils/tweet-notify.ts";

/**
 * Tweet-Alarm: Ping mit Link, sobald ein X/Twitter-Account einen neuen Tweet postet (ninou2, 13.11.2026: "a twitter command, just like
 * the title and live notifications ... for people u choose to track"). Aufbau wie titlenotify. Der Alarm wird immer im EIGENEN Channel der
 * Person gepostet (ninou2, 14.11.2026). Versand im Cron tweet-notify.
 */
export default declare({
	Name: "tweetnotify",
	Aliases: ["twn", "tn2", "tweetalert", "twitternotify"],
	Cooldown: 3000,
	Description: "Alerts you with the link when an X/Twitter account posts a new tweet — and pings you.",
	Usage: `tweetnotify <account> [x1-x${MAX_TIMES}] [message] | remove <account> | list`,
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function tweetnotify (context, ...args) {
		const display = context.displayName;
		const { channel, user } = context;
		if (!channel) {
			return { success: false, reply: `@${display}, this only works in a channel.` };
		}

		const invocation = `${context.usedPrefix}${context.invocation}`;
		const first = cleanHandle(args[0]);
		if (first === "list") {
			const list = await core.Query.getRecordset<string[]>(rs => rs
				.select("Account")
				.from("selfbot2_data", "Tweet_Notify")
				.where("User_Alias = %n", user.ID)
				.flat("Account")
			);
			return {
				reply: (list.length > 0)
					? `@${display}, tweet alerts (${list.length}): ${await listOrLink(list, `Tweet alerts of ${user.Name}`)}`
					: `@${display}, no tweet alerts set. Use "${invocation} <account>" to add one.`
			};
		}

		if (first === "remove" || first === "del" || first === "stop") {
			const account = cleanHandle(args[1]);
			if (!account) {
				return { success: false, reply: `@${display}, Usage: ${invocation} remove <account>` };
			}

			const before = (await core.Query.getRecordset<number | undefined>(rs => rs
				.select("COUNT(*) AS Count").from("selfbot2_data", "Tweet_Notify").where("User_Alias = %n", user.ID).where("Account = %s", account).single().flat("Count")
			)) ?? 0;
			await core.Query.raw(`DELETE FROM selfbot2_data.Tweet_Notify WHERE User_Alias = ${Number(user.ID)} AND Account = '${core.Query.escapeString(account)}'`);
			return { reply: (Number(before) > 0) ? `@${display}, tweet alert for ${account} removed.` : `@${display}, you had no tweet alert for ${account}.` };
		}

		if (!first) {
			return { success: false, reply: `@${display}, Usage: ${invocation} <account> — pings you with the link when they post a new tweet.` };
		}
		else if (!HANDLE.test(first)) {
			return { success: false, reply: `@${display}, "${first}" is not a valid X/Twitter handle.` };
		}

		const exists = await accountExists(first);
		if (exists === null) {
			return { success: false, reply: `@${display}, couldn't check "${first}" on X right now, try again in a few minutes.` };
		}
		else if (!exists) {
			return { success: false, reply: `@${display}, no tweets found for "${first}" (unknown account or no public tweets).` };
		}

		// Alles nach dem Account ist der eigene Zusatztext (ninou2, 13.11.2026), erneutes Eintragen aendert ihn.
		// Optional "x3" direkt hinter dem Account: so oft wird die Meldung gepostet (1-5), Standard 1
		const rest = args.slice(1);
		const timesToken = /^x([1-5])$/i.exec(rest[0] ?? "");
		const times = (timesToken) ? cleanTimes(timesToken[1]) : 1;
		if (timesToken) {
			rest.shift();
		}

		const message = cleanMessage(rest.join(" "));
		if (rest.join(" ").trim().length > MAX_MESSAGE) {
			return { success: false, reply: `@${display}, the message is too long (max ${MAX_MESSAGE} characters).` };
		}

		// Gepostet wird im eigenen Channel der Person, nicht im Chat, in dem der Befehl steht
		const home = homeChannel(user);
		if (!home) {
			return { success: false, reply: `@${display}, tweet alerts are posted in your own channel, but I'm not in #${user.Name}. Ask the bot owner to add the bot there first.` };
		}

		await core.Query.raw(
			`INSERT INTO selfbot2_data.Tweet_Notify (Channel, Account, User_Alias, Message, Times) VALUES (${home.ID}, '${core.Query.escapeString(first)}', ${Number(user.ID)}, '${core.Query.escapeString(message)}', ${times})`
			+ " ON DUPLICATE KEY UPDATE Message = VALUES(Message), Times = VALUES(Times), Enabled = 1"
		);
		console.log(`[tweetnotify] ${user.Name} -> ${first} (gepostet in #${home.Name}, eingegeben in #${channel.Name})`);
		return {
			reply: `@${display}, ✅ Tweet alert for ${first} set${(home.ID === channel.ID) ? "" : ` (posted in #${home.Name})`}${(times > 1) ? ` (posted ${times}x)` : ""}${(message) ? ` with your message "${message}"` : ""}. You'll be pinged with the link when they post a new tweet.`
		};
	},
	Dynamic_Description: null
});
