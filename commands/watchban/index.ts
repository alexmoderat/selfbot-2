import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";

/**
 * Alte Aufrufe addwatch / removewatch / listwatch aus sb-v2. Dort schrieben sie in data/watch-channels.json, die seit
 * dem Umbau niemand mehr las ("Bot restart required" ohne Wirkung) - hier verwalten sie dieselben Watch-Channels
 * wie !watch, wirken also sofort.
 */
export default declare({
	Name: "watchban",
	Aliases: ["addwatch", "removewatch", "listwatch"],
	Cooldown: 3000,
	Description: "Manage the watch list (channels that are additionally observed).",
	Usage: "addwatch <channel> | removewatch <channel> | listwatch",
	Flags: ["owner"],
	Params: [],
	Whitelist_Response: null,
	Code: async function watchban (context, arg1, arg2) {
		const display = context.displayName;
		// Aufruf ueber Alias bestimmt die Aktion; ueber den Hauptnamen kommt sie als Argument
		const action = (context.invocation === "watchban") ? arg1?.toLowerCase()
			: (context.invocation === "addwatch") ? "add"
				: (context.invocation === "removewatch") ? "remove"
					: "list";
		const target = ((context.invocation === "watchban") ? arg2 : arg1)?.toLowerCase().replace(/^[@#]+/, "");

		if (action === "list") {
			const list = sb.modules.watchChannels.listWatchChannels().map(i => i.Name);
			return { reply: (list.length === 0) ? `@${display} The watch list is empty.` : `@${display} Watch list (${list.length}): ${await listOrLink(list, "Watch list")}` };
		}
		else if (action !== "add" && action !== "remove") {
			return { reply: `@${display} Usage: addwatch <channel> | removewatch <channel> | listwatch` };
		}
		else if (!target) {
			return { reply: `@${display} No channel given.` };
		}

		if (action === "add") {
			const result = await sb.modules.watchChannels.addWatchChannel(target);
			if (!result.ok) {
				return { reply: (result.reason === "notfound") ? `@${display} Channel ${target} not found.` : `@${display} ${target} is already active (mode ${result.channel?.Mode ?? "?"}).` };
			}

			return { reply: `@${display} ✅ ${result.channel.Name} added to the watch list.` };
		}

		return { reply: (await sb.modules.watchChannels.removeWatchChannel(target)) ? `@${display} ✅ ${target} removed from the watch list.` : `@${display} ${target} is not on the watch list.` };
	},
	Dynamic_Description: null
});
