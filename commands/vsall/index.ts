import { topListHint } from "../../utils/tracking-format.ts";
import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { formatShortDate } from "../../utils/tracking-format.ts";

/** Laengster gesehener Watch-Streak eines Zuschauers in irgendeinem Channel, aus sb-v2 */
export default declare({
	Name: "vsall",
	Aliases: ["vsbest"],
	Cooldown: 3000,
	Description: "Longest watch streak the bot has seen for a viewer in any channel.",
	Usage: "vsall [user]",
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function vsall (context, userRaw) {
		const display = context.displayName;
		// "!vsall 3", "!vs top3": gemeint ist die Top-Liste (ninou2, 17. und 24.10.2026) - die gibt es als !vstop
		const top = topListHint(userRaw);
		if (top) {
			return { reply: `@${display}, ${top}` };
		}
		const login = (userRaw ?? context.user.Name).replace(/^@/, "").toLowerCase();
		const user = await fetchTwitchUser(login).catch(() => null);
		if (!user) {
			return { reply: `@${display}, no Twitch account named "${login}" exists.` };
		}

		const best = await sb.modules.channelStats.getBestWatchStreak(user.id);
		if (!best?.Best_Value || !best.Best_Seen_At) {
			return { reply: `@${display}, no watch streak recorded for ${login} yet.` };
		}

		return { reply: `@${display}, ${login}'s longest watch streak seen in any channel: > ${best.Best_Value} < in #${best.Channel_Name} (on ${formatShortDate(best.Best_Seen_At)})` };
	},
	Dynamic_Description: null
});
