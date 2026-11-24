import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { addExtra, callAdmin, currentChannels, getExtras, readAdminKey, removeExtra, resolveIds } from "../../utils/justlog.ts";

/**
 * Channels im oeffentlichen Chat-Logger (justlog) verwalten, aus sb-v2. Die Bot-Channels pflegt der Cron justlog-sync;
 * dieser Command ist fuer Channels ohne den Bot - sie landen in einer Zusatzliste, damit der Abgleich sie nicht
 * wieder entfernt. Hinzufuegen/Entfernen wirkt sofort ueber justlogs Admin-API.
 */
export default declare({
	Name: "logchannel",
	Aliases: ["logs", "addlog"],
	Cooldown: 3000,
	Description: "Manages the channels of the public chat logger.",
	Usage: "logchannel add <channel> | remove <channel> | list",
	// Entfernen nur nach zweiter Bestaetigung (ninou2, 06.10.2026)
	Flags: ["owner", "confirm"],
	Params: [],
	Whitelist_Response: null,
	Code: async function logchannel (context, ...args) {
		const display = context.displayName;
		const sub = String(args[0] ?? "").toLowerCase();
		const channel = String(args[1] ?? "").toLowerCase().replace(/^[@#]+/, "").trim();

		const key = readAdminKey();
		if (!key) {
			return { reply: `@${display}, no admin key for justlog found.` };
		}

		if (sub === "list" || !sub) {
			const [tracked, extras] = await Promise.all([currentChannels().catch(() => []), getExtras().catch(() => [])]);
			const shown = (extras.length > 0) ? `: ${await listOrLink(extras, "Logger channels added by hand")}` : "";
			return { reply: `@${display}, the logger tracks ${tracked.length} channels, ${extras.length} of them added by hand${shown}.` };
		}
		else if (!channel) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${sub} <channel>` };
		}

		if (sub === "add") {
			const [id] = await resolveIds([channel]);
			if (!id) {
				return { reply: `@${display}, channel "${channel}" does not exist.` };
			}

			const tracked = await currentChannels().catch(() => []);
			if (tracked.some(i => i.name === channel)) {
				// Trotzdem in die Zusatzliste, sonst faellt er beim naechsten Abgleich raus, falls der Bot geht
				await addExtra(channel);
				return { reply: `@${display}, ${channel} is already being logged — now also added permanently.` };
			}

			await callAdmin("POST", [id], key);
			await addExtra(channel);
			return { reply: `@${display}, ✅ ${channel} is now being logged.` };
		}
		else if (sub === "remove" || sub === "del") {
			const tracked = await currentChannels().catch(() => []);
			const match = tracked.find(i => i.name === channel);
			const wasExtra = await removeExtra(channel);
			if (!match) {
				return {
					reply: (wasExtra)
						? `@${display}, ${channel} removed from the list (the logger was not tracking it anyway).`
						: `@${display}, ${channel} is not being logged.`
				};
			}

			await callAdmin("DELETE", [match.userID], key);
			return {
				reply: `@${display}, ${channel} is no longer being logged.${(wasExtra) ? "" : " Note: the bot is in that channel, the next sync will add it again."}`
			};
		}

		return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} add|remove <channel> | list` };
	},
	Dynamic_Description: null
});
