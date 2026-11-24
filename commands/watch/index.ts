import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";

/**
 * Watch-Channels: Channels, die der Bot ohne Mod-Status mitliest (Mode "Read"), aus sb-v2.
 * Entfernen trifft nur Watch-Channels - wo der Bot Mod ist, bleibt er.
 */
export default declare({
	Name: "watch",
	Aliases: [],
	Cooldown: 3000,
	Description: "Manage channels the bot reads along in without mod status.",
	Usage: "watch <add|remove|list> [channel]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function watch (context, sub, targetRaw) {
		const display = context.displayName;
		const action = sub?.toLowerCase();
		const target = targetRaw?.toLowerCase().replace(/^[@#]+/, "").trim();

		if (action === "list") {
			const list = sb.modules.watchChannels.listWatchChannels().map(i => i.Name);
			return { reply: `@${display}, watch channels (${list.length}): ${(list.length > 0) ? await listOrLink(list, "Watch channels") : "none"}` };
		}
		else if ((action !== "add" && action !== "remove") || !target) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <add|remove|list> [channel]` };
		}

		if (action === "add") {
			const result = await sb.modules.watchChannels.addWatchChannel(target);
			if (!result.ok) {
				return {
					reply: (result.reason === "notfound")
						? `@${display}, channel "${target}" not found.`
						: `@${display}, I'm already active in #${result.channel?.Name ?? target} (mode ${result.channel?.Mode ?? "?"}).`
				};
			}

			return { reply: `@${display}, ${result.channel.Name} added to the watch channels (ID: ${result.channel.Specific_ID}).` };
		}

		const removed = await sb.modules.watchChannels.removeWatchChannel(target);
		return { reply: (removed) ? `@${display}, ${target} removed from the watch channels.` : `@${display}, ${target} is not in the watch channels.` };
	},
	Dynamic_Description: null
});
