import { declare } from "../../classes/command.ts";
import { streamData } from "../../singletons/stream-tracking.ts";
import { fmtDate, tiesNote, yearlyBreakdown } from "../../utils/streamer-streak.ts";

/**
 * X/365 fuer jedes Jahr mit Daten samt laengstem Streak, aus sb-v2 (ninou2, 29.09.2026). Kein "so far" - "when its in
 * the past, its already done". Am Ende der Tracking-Start dieses Channels (ninou2, 30.09.2026, "——" als Trenner).
 */
export default declare({
	Name: "streamerstreakhistory",
	Aliases: ["streakhistory", "ssh"],
	Cooldown: 3000,
	Description: "Yearly streaming-day breakdown (X/365) for a channel, for every year with recorded data. Defaults to the current channel.",
	Usage: "streamerstreakhistory [channel]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function streamerstreakhistory (context, targetRaw) {
		const display = context.displayName;
		const channel = (targetRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();
		const own = (channel === context.channel?.Name);
		const userId = await streamData.fetchUserId(channel);
		if (!userId) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const days = await streamData.getDays(userId);
		if (days.length === 0) {
			return { reply: `@${display}, no stream days recorded yet for ${(own) ? "this channel" : `#${channel}`} — either tracking just started, or that's not a channel I watch.` };
		}

		const years = yearlyBreakdown(days).map(({ year, count, total, longestStreak, longestStart, longestEnd, longestTies }) => (
			`${year}: ${count}/${total} [ their LONGEST streak was ${longestStreak} , Recorded from ${fmtDate(longestStart as string)} to ${fmtDate(longestEnd as string)}${tiesNote(longestTies)} ]`
		)).join(", ");

		return { reply: `@${display}, ${channel}'s yearly stream streak history — ${years} —— tracking for this channel started on ${fmtDate(days[0])}` };
	},
	Dynamic_Description: null
});
