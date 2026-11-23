import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { fetchChannelInfo } from "../../utils/twitch-info.ts";

/** Titel und Kategorie eines beliebigen Channels, nur zum Anzeigen (sb-v2, ninou2, 06.10.2026: "make check a streamer title") */
export default declare({
	Name: "title",
	Aliases: [],
	Cooldown: 3000,
	Description: "Shows the stream title and category of a channel. Defaults to the current channel. To change it, use settitle.",
	Usage: "title [channel]",
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function title (context, targetRaw) {
		const display = context.displayName;
		const channel = (targetRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();

		const user = (channel) ? await fetchTwitchUser(channel).catch(() => null) : null;
		const info = (user) ? await fetchChannelInfo(user.id).catch(() => null) : null;
		if (!info) {
			return { reply: `@${display}, no channel named "${channel}" found.` };
		}

		return { reply: `@${display}, ${channel}'s title: " ${info.title} "${(info.game) ? ` (Category: ${info.game})` : ""}` };
	},
	Dynamic_Description: null
});
