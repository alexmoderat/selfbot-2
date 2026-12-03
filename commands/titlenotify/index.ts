import { listOrLink } from "../../utils/list-reply.ts";
import { baseUrl } from "../../utils/user-tokens.ts";
import { declare } from "../../classes/command.ts";
import { MAX_MESSAGE, MAX_TIMES, cleanMessage, cleanTimes, homeChannel } from "../../utils/tweet-notify.ts";

/**
 * Alarm auf Titelwechsel eines Streamers, aus sb-v2 - Vorwarnung, die meisten setzen den Titel kurz vor dem
 * Live-Gehen. Das Abo gehoert der Person (Ping an die Abonnenten), deshalb fuer alle.
 */
const clean = (s: string | undefined) => String(s ?? "").toLowerCase().replace(/^[@#]+/, "").trim();

export default declare({
	Name: "titlenotify",
	Aliases: ["tc", "tn", "titlealarm"],
	Cooldown: 3000,
	Description: "Alerts you when a streamer changes their title — and pings you.",
	Usage: `titlenotify <streamer> [x1-x${MAX_TIMES}] [message] | remove <streamer> | list | optout | optin`,
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function titleNotify (context, ...args) {
		const display = context.displayName;
		const channel = context.channel;
		const user = context.user;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const first = clean(args[0]);
		if (first === "list") {
			const list = await core.Query.getRecordset<string[]>(rs => rs
				.select("Streamer_Login")
				.from("selfbot2_data", "Title_Notify")
				.where("Channel = %n", channel.ID)
				.where("User_Alias = %n", user.ID)
				.flat("Streamer_Login")
			);
			return {
				reply: (list.length > 0)
					? `@${display}, title alerts (${list.length}): ${await listOrLink(list, `Title alerts of ${user.Name}`)}`
					: `@${display}, no title alerts set. Use "${context.invocation} <streamer>" to add one.`
			};
		}

		// optout/optin gilt fuer alle Channels - es geht um die Person
		if (first === "optout" || first === "optin") {
			if (!user.Twitch_ID) {
				return { reply: `@${display}, I don't know your Twitch ID yet.` };
			}

			const id = sb.modules.notifications.escape(user.Twitch_ID);
			if (first === "optout") {
				await core.Query.raw(`INSERT IGNORE INTO selfbot2_data.Title_Notify_Optout (Streamer_ID) VALUES (${id})`);
				const removed = await core.Query.raw(`DELETE FROM selfbot2_data.Title_Notify WHERE Streamer_ID = ${id}`) as { affectedRows: number; };
				return {
					reply: `@${display}, you're opted out — nobody can subscribe to your title changes anymore`
						+ `${(removed.affectedRows) ? `, ${removed.affectedRows} existing alert(s) removed` : ""}. Undo with "${context.invocation} optin".`
				};
			}

			const result = await core.Query.raw(`DELETE FROM selfbot2_data.Title_Notify_Optout WHERE Streamer_ID = ${id}`) as { affectedRows: number; };
			return {
				reply: (result.affectedRows > 0)
					? `@${display}, you're opted back in — others can subscribe to your title changes again.`
					: `@${display}, you weren't opted out.`
			};
		}

		if (first === "remove" || first === "del" || first === "stop") {
			const streamer = clean(args[1]);
			if (!streamer) {
				return { reply: `@${display}, Usage: ${context.invocation} remove <streamer>` };
			}

			const result = await core.Query.raw(`DELETE FROM selfbot2_data.Title_Notify WHERE Channel = ${channel.ID} AND User_Alias = ${user.ID} AND Streamer_Login = ${sb.modules.notifications.escape(streamer)}`) as { affectedRows: number; };
			return {
				reply: (result.affectedRows > 0)
					? `@${display}, title alert for ${streamer} removed.`
					: `@${display}, you had no alert for ${streamer}.`
			};
		}

		if (!first) {
			return { reply: `@${display}, Usage: ${context.invocation} <streamer> — pings you when they change their stream title.` };
		}
		if (first === user.Name) {
			return { reply: `@${display}, you'll notice your own title change without help.` };
		}

		const streamer = await sb.modules.notifications.resolveStreamer(first);
		if (!streamer) {
			return { reply: `@${display}, streamer "${first}" not found.` };
		}

		const optedOut = await core.Query.getRecordset<string | undefined>(rs => rs
			.select("Streamer_ID")
			.from("selfbot2_data", "Title_Notify_Optout")
			.where("Streamer_ID = %s", streamer.id)
			.single()
			.flat("Streamer_ID")
		);
		if (optedOut) {
			return { reply: `@${display}, ${first} opted out of title alerts.` };
		}

		// Alles nach dem Streamer ist der eigene Zusatztext (ninou2, 13.11.2026), erneutes Eintragen aendert ihn
		const rest = args.slice(1);
		const timesToken = /^x([1-5])$/i.exec(rest[0] ?? "");
		const times = (timesToken) ? cleanTimes(timesToken[1]) : 1;
		if (timesToken) {
			rest.shift();
		}
		const rawMessage = rest.join(" ").trim();
		if (rawMessage.length > MAX_MESSAGE) {
			return { reply: `@${display}, the message is too long (max ${MAX_MESSAGE} characters).` };
		}
		const message = cleanMessage(rawMessage);

		// Gepostet wird im eigenen Channel der Person, nicht im Chat, in dem der Befehl steht (ninou2, 14.11.2026)
		const home = homeChannel(user);
		if (!home) {
			return { reply: `@${display}, title alerts are posted in your own channel, but I'm not in #${user.Name}. Add me at ${baseUrl()}/dashboard first.` };
		}

		sb.modules.notifications.watchTitle(streamer.id);
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Title_Notify (Channel, Streamer_ID, Streamer_Login, User_Alias, Message, Times)
			VALUES (${home.ID}, ${sb.modules.notifications.escape(streamer.id)}, ${sb.modules.notifications.escape(streamer.login)}, ${user.ID}, ${(message) ? sb.modules.notifications.escape(message) : "NULL"}, ${times})
			ON DUPLICATE KEY UPDATE Message = VALUES(Message), Times = VALUES(Times), Enabled = 1
		`);
		console.log(`[titlenotify] ${user.Name} -> ${streamer.login} (gepostet in #${home.Name}, eingegeben in #${channel.Name})`);
		return { reply: `@${display}, ✅ Title alert for ${first} set${(home.ID === channel.ID) ? "" : ` (posted in #${home.Name})`}${(times > 1) ? ` (posted ${times}x)` : ""}${(message) ? ` with your message "${message}"` : ""}. You'll be pinged when they change their title — usually shortly before going live.` };
	},
	Dynamic_Description: null
});
