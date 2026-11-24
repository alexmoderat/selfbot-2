import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { fetchClips } from "../../utils/twitch-info.ts";

/** Meistgesehener der letzten Clips eines Channels ueber Helix "Get Clips", aus sb-v2 (alexmoderat, 29.09.2026) */
export default declare({
	Name: "clips",
	Aliases: ["clip"],
	Cooldown: 3000,
	Description: "Shows the most-viewed recent clip of a channel. Defaults to the current channel.",
	Usage: "clips [channel]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function clips (context, channelRaw) {
		const display = context.displayName;
		const channel = (channelRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();

		const user = (channel) ? await fetchTwitchUser(channel).catch(() => null) : null;
		if (!user) {
			return { reply: `@${display}, channel "${channel}" not found.` };
		}

		const list = await fetchClips(user.id);
		if (list.length === 0) {
			return { reply: `@${display}, #${channel} has no clips.` };
		}

		const top = list.reduce((a, b) => ((b.view_count > a.view_count) ? b : a));
		return {
			reply: `@${display}, top clip for #${channel}: "${top.title}" by ${top.creator_name} `
				+ `— ${top.view_count.toLocaleString("en-US")} views — ${top.url}`
		};
	},
	Dynamic_Description: null
});
