import { cleanTimes } from "../../utils/tweet-notify.ts";
import { declare } from "../../classes/command.ts";
import { uploadToOwnHaste } from "../../utils/haste.ts";

/**
 * Benachrichtigungen einrichten, aus sb-v2:
 *   notify live <streamer> [text]   Ansage, wenn der Streamer live/offline geht
 *   notify ban <user> [text]        Ansage, wenn der Account einen Twitch-Ban bekommt (crons/ban-watch)
 *   unnotify live|ban <name>, notify list / listevents
 */
const EVENTS = new Set(["live", "ban"]);
const cleanLogin = (s: string | undefined) => String(s ?? "").toLowerCase().replace(/^[@#]+/, "");

const listAll = async (channelId: number, channelName: string, display: string) => {
	const live = await core.Query.getRecordset<{ Streamer_Login: string; Message: string | null; }[]>(rs => rs
		.select("Streamer_Login", "Message")
		.from("selfbot2_data", "Notify_Live")
		.where("Channel = %n", channelId)
		.orderBy("Added ASC")
	);
	const ban = await core.Query.getRecordset<{ Login: string; Message: string | null; }[]>(rs => rs
		.select("Login", "Message")
		.from("selfbot2_data", "Notify_Ban")
		.where("Channel = %n", channelId)
		.orderBy("Added ASC")
	);

	if (live.length === 0 && ban.length === 0) {
		return { reply: `@${display}, no active event notifications in #${channelName}.` };
	}

	// Immer als Link - die Liste im Chat war zu lang (alexmoderat, 24.10.2026: "im chat das ist arsch");
	// sb-v2 wechselte erst ab 450 Zeichen
	const text = [
		`Event notifications for #${channelName}`,
		"=".repeat(40),
		...((live.length > 0) ? ["", `live (${live.length}):`, ...live.map(i => `  ${i.Streamer_Login}${(i.Message) ? ` — ${i.Message}` : ""}`)] : []),
		...((ban.length > 0) ? ["", `ban (${ban.length}):`, ...ban.map(i => `  ${i.Login}${(i.Message) ? ` — ${i.Message}` : ""}`)] : [])
	].join("\n");

	try {
		const url = await uploadToOwnHaste(text);
		return { reply: `@${display}, Events in #${channelName} (${live.length} live, ${ban.length} ban): ${url}` };
	}
	catch {
		return { reply: `@${display}, Events in #${channelName}: ${live.length} live, ${ban.length} ban (upload failed).` };
	}
};

export default declare({
	Name: "notify",
	Aliases: ["unnotify", "listevents"],
	Cooldown: 3000,
	Description: "Set up notifications for stream start and Twitch bans.",
	Usage: "notify live <streamer> [x1-x5] [text] | notify ban <user> [text] | unnotify live|ban <name> | listevents",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function notify (context, ...args) {
		const display = context.displayName;
		const channel = context.channel;
		const mode = context.invocation;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const sub = args[0]?.toLowerCase();
		// "sb notify listevents" (Xyqra, 24.10.2026) wie "sb listevents" / "sb notify list"
		if (mode === "listevents" || (mode === "notify" && (sub === "list" || sub === "listevents" || sub === "events"))) {
			return await listAll(channel.ID, channel.Name, display);
		}

		if (!sub || !EVENTS.has(sub)) {
			return { reply: `@${display}, Usage: ${mode} <live|ban> <name>${(mode === "notify") ? " [text]" : ""}` };
		}

		const target = cleanLogin(args[1]);
		if (!target) {
			return { reply: `@${display}, Usage: ${mode} ${sub} <${(sub === "live") ? "streamer" : "user"}>${(mode === "notify") ? " [text]" : ""}` };
		}

		if (mode === "unnotify") {
			if (sub === "live") {
				const result = await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Live WHERE Channel = ${channel.ID} AND Streamer_Login = ${sb.modules.notifications.escape(target)}`) as { affectedRows: number; };
				return {
					reply: (result.affectedRows > 0)
						? `@${display}, Live notification for ${target} removed.`
						: `@${display}, ${target} was not on the live notify list.`
				};
			}

			const result = await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Ban WHERE Channel = ${channel.ID} AND Login = ${sb.modules.notifications.escape(target)}`) as { affectedRows: number; };
			return {
				reply: (result.affectedRows > 0)
					? `@${display}, ✅ ${target} removed from ban watch.`
					: `@${display}, ${target} was not on ban watch.`
			};
		}

		// Anzahl 1-5 nur bei "live": "notify live <streamer> x3 [text]" (ninou2, 13.11.2026)
		const rest = args.slice(2);
		const timesToken = (sub === "live") ? /^x([1-5])$/i.exec(rest[0] ?? "") : null;
		const times = (timesToken) ? cleanTimes(timesToken[1]) : 1;
		if (timesToken) {
			rest.shift();
		}
		const customMessage = rest.join(" ").trim() || null;
		const extra = `${(times > 1) ? ` Posted ${times}x.` : ""}${(customMessage) ? ` Message: "${customMessage}"` : ""}`;
		const message = (customMessage) ? sb.modules.notifications.escape(customMessage) : "NULL";

		if (sub === "live") {
			const streamer = await sb.modules.notifications.resolveStreamer(target);
			if (!streamer) {
				// sb-v2 speicherte trotzdem ("notification saved, but ...") - ohne Twitch-ID kann hier nichts abonniert werden
				return { reply: `@${display}, ${target} could not be resolved — please check the name.` };
			}

			await core.Query.raw(`
				INSERT INTO selfbot2_data.Notify_Live (Channel, Streamer_ID, Streamer_Login, Message, Times)
				VALUES (${channel.ID}, ${sb.modules.notifications.escape(streamer.id)}, ${sb.modules.notifications.escape(streamer.login)}, ${message}, ${times})
				ON DUPLICATE KEY UPDATE Streamer_Login = VALUES(Streamer_Login), Message = VALUES(Message), Times = VALUES(Times), Enabled = 1
			`);
			// Sofort abonnieren, sonst greift es erst mit notify-resync
			sb.modules.notifications.watchStreamer(streamer.id);
			sb.modules.notifications.watchTitle(streamer.id);
			console.log(`[notify] live ${streamer.login} in #${channel.Name}`);
			return { reply: `@${display}, ✅ Live notification for ${target} added.${extra}` };
		}

		await core.Query.raw(`
			INSERT INTO selfbot2_data.Notify_Ban (Channel, Login, Message) VALUES (${channel.ID}, ${sb.modules.notifications.escape(target)}, ${message})
			ON DUPLICATE KEY UPDATE Message = VALUES(Message), Notified = NULL
		`);
		console.log(`[notify] ban ${target} in #${channel.Name}`);
		return { reply: `@${display}, ✅ Watching ${target} for Twitch bans.${extra}` };
	},
	Dynamic_Description: null
});
