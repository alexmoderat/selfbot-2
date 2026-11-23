import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { formatStreakStart } from "../../utils/tracking-format.ts";

/**
 * Wann der Watch-Streak eines Zuschauers begann, geschaetzt aus dem letzten geteilten Wert und den Streamtagen, dazu die erste
 * gesehene Teilung (ninou2, 03.11.2026: "!viewerstreakstart !vss", "better tell when the 1st started").
 */
export default declare({
	Name: "viewerstreakstart",
	Aliases: ["vss"],
	Cooldown: 3000,
	Description: "Shows about when a viewer's Watch streak started in this channel, estimated from their last shared streak and the stream days, and their first shared streak if known.",
	Usage: "viewerstreakstart [user]",
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function viewerstreakstart (context, userRaw) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel?.Specific_ID) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const login = (userRaw ?? context.user.Name).replace(/^@/, "").toLowerCase();
		const user = await fetchTwitchUser(login).catch(() => null);
		if (!user) {
			return { reply: `@${display}, no Twitch account named "${login}" exists.` };
		}

		const row = await sb.modules.channelStats.getWatchStreak(channel.Specific_ID, user.id);
		if (!row) {
			return { reply: `@${display}, no watch streak recorded for ${login} in #${channel.Name} yet.` };
		}

		const days = await sb.modules.streamTracking.streamData.getDays(channel.Specific_ID);
		return { reply: `@${display}, ${formatStreakStart(login, channel.Name, row, days)}.` };
	},
	Dynamic_Description: null
});
