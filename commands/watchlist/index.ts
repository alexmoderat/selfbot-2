import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";

/**
 * Eigene "suspicious chatter"-Liste je Channel, rein informativ, aus sb-v2. Twitchs natives Feature hat keine
 * oeffentliche API, nur eine interne GQL-Mutation - statt das nachzubauen ein Merkzettel fuer Mods.
 */
export default declare({
	Name: "watchlist",
	Aliases: ["suspicious"],
	Cooldown: 3000,
	Description: "Manages a per-channel watchlist of suspicious chatters (informational only).",
	Usage: "watchlist add <user> [reason] | watchlist remove <user> | watchlist list",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function watchlist (context, sub, target, ...rest) {
		const display = context.displayName;
		const channel = context.channel;
		const action = sub?.toLowerCase();
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}
		else if (action !== "add" && action !== "remove" && action !== "list") {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} add <user> [reason] | remove <user> | list` };
		}

		if (action === "list") {
			const entries = await sb.modules.watchlist.getWatchlist(channel);
			if (entries.length === 0) {
				return { reply: `@${display}, watchlist is empty.` };
			}

			const names = entries.map(i => i.Login + ((i.Reason) ? ` — ${i.Reason}` : ""));
			return { reply: `@${display}, watchlist (${entries.length}): ${await listOrLink((entries.length > 5) ? names : entries.map(i => i.Login), `Watchlist #${channel.Name}`)}` };
		}

		const login = target?.toLowerCase().replace(/^[@#]+/, "").trim();
		if (!login) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${action} <user>` };
		}

		if (action === "add") {
			await sb.modules.watchlist.addToWatchlist(channel, login, rest.join(" ").trim() || null, display);
			return { reply: `@${display}, ${login} added to watchlist.` };
		}

		const removed = await sb.modules.watchlist.removeFromWatchlist(channel, login);
		return { reply: (removed) ? `@${display}, ${login} removed from watchlist.` : `@${display}, ${login} was not on the watchlist.` };
	},
	Dynamic_Description: null
});
