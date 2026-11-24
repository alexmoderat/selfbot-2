import { declare } from "../../classes/command.ts";
import { findExtra } from "../../singletons/channel-manager.ts";
import { uploadList } from "../../utils/haste.ts";

/** Channels, in denen der Bot noch aktiv, aber nicht (mehr) Mod ist - aus sb-v2 */
export default declare({
	Name: "extrachannels",
	Aliases: [],
	Cooldown: 3000,
	Description: "Shows channels the bot is still in but no longer mod in.",
	Usage: "extrachannels",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function extrachannels (context) {
		const display = context.displayName;
		const active = sb.Channel.getJoinableForPlatform(context.platform);
		const extra = await findExtra();
		if (!extra) {
			return { reply: `@${display}, the moderated channel list from Twitch is unavailable right now.` };
		}

		const modCount = active.length - extra.length;
		if (extra.length === 0) {
			return { reply: `@${display}, no discrepancy — live: ${active.length}, mods: ${modCount}` };
		}

		const url = await uploadList("Live-joined but not (or no longer) mod", extra.map(i => `${i.Name} (${i.Mode})`));
		return { reply: `@${display}, live: ${active.length}, mods: ${modCount}, discrepancy: ${extra.length}: ${url}` };
	},
	Dynamic_Description: null
});
