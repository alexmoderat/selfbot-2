import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";

/**
 * Globale Beobachtungsliste, aus sb-v2: jede Nachricht des Accounts in einem der Bot-Channels wird im Mod-Log
 * gemeldet (Modul watched-user-notice), kein Ban. Zuordnung ueber die User-ID, damit eine Umbenennung nichts aendert.
 */
export default declare({
	Name: "watchalert",
	Aliases: ["wa"],
	Cooldown: 3000,
	Description: "Global watch list: every message of a listed account in any of the bot's channels is reported in the mod log (no ban).",
	Usage: "watchalert add <user> [reason] | remove <user> | list",
	Flags: ["owner"],
	Params: [],
	Whitelist_Response: null,
	Code: async function watchalert (context, sub, target, ...rest) {
		const display = context.displayName;
		const action = sub?.toLowerCase();

		if (action === "list") {
			const entries = await sb.modules.watchAlerts.list();
			if (entries.length === 0) {
				return { reply: `@${display}, the watch list is empty.` };
			}

			const names = entries.map(i => i.login + ((i.reason) ? ` (${i.reason.slice(0, 30)})` : ""));
			return { reply: `@${display}, watching ${entries.length}: ${await listOrLink(names, "Watch alerts")}` };
		}
		else if (action !== "add" && action !== "remove") {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} add <user> [reason] | remove <user> | list` };
		}

		const login = target?.replace(/^[@#]+/, "").toLowerCase().trim();
		if (!login) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${action} <user>` };
		}

		if (action === "remove") {
			const removed = await sb.modules.watchAlerts.remove(login);
			return { reply: `@${display}, ${(removed) ? `${login} removed from the watch list.` : `${login} was not on the watch list.`}` };
		}

		const id = (await fetchTwitchUser(login).catch(() => null))?.id ?? null;
		const reason = rest.join(" ").trim() || null;
		await sb.modules.watchAlerts.add(login, id, reason, context.user.Name);
		return { reply: `@${display}, watching ${login}${(id) ? ` (${id})` : " (ID not found — matching by name only)"}${(reason) ? `: ${reason}` : ""}.` };
	},
	Dynamic_Description: null
});
