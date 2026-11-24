import { declare } from "../../classes/command.ts";
import { streamData } from "../../singletons/stream-tracking.ts";
import { formatMonthlyBreakdown } from "../../utils/stream-hours.ts";
import { fmtDate } from "../../utils/streamer-streak.ts";

/**
 * Live-Stunden pro Jahr fuer jedes Jahr mit Daten, oder mit "2026monthly"/nackter Jahreszahl Monat fuer Monat, aus sb-v2
 * (ninou2, 08.10.2026, Layout "*2026* —>[2h] // ..."). Tracking-Start tagesgenau (Stream_Hours_First_Seen), beim
 * Monats-Breakdown nur, wenn das Tracking in genau diesem Jahr begann.
 */
export default declare({
	Name: "hoursstreamedhistory",
	Aliases: ["hourshistory", "hsh"],
	Cooldown: 3000,
	Description: "Yearly total hours streamed for a channel, for every year with recorded data — or, with YYYYmonthly (e.g. 2026monthly), a per-month breakdown of that year. Defaults to the current channel.",
	Usage: "hoursstreamedhistory [channel] [year|YYYYmonthly]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function hoursstreamedhistory (context, ...args) {
		const display = context.displayName;
		let yearRaw: string | undefined;
		let channelRaw: string | undefined;
		for (const arg of args) {
			const monthly = arg.match(/^(\d{4})monthly$/i);
			if (monthly) {
				yearRaw = monthly[1];
			}
			else if (/^\d{4}$/.test(arg)) {
				yearRaw = arg;
			}
			else {
				channelRaw ??= arg;
			}
		}

		const channel = (channelRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();
		const own = (channel === context.channel?.Name);
		const where = (own) ? "this channel" : `#${channel}`;
		const userId = await streamData.fetchUserId(channel);
		if (!userId) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const firstSeen = await streamData.getFirstSeen(userId);
		if (yearRaw) {
			const year = Number(yearRaw);
			const rows = await streamData.getMonthlyBreakdown(userId, year);
			if (rows.length === 0) {
				return { reply: `@${display}, no stream hours recorded for ${where} in ${year} — either tracking just started, or that's not a channel I watch.` };
			}

			const trackingStart = (firstSeen && Number(firstSeen.slice(0, 4)) === year) ? ` (tracking started on ${fmtDate(firstSeen)})` : "";
			return { reply: `@${display}, ${channel}'s Monthly Streaming Hours of the YEAR ${year} : ${formatMonthlyBreakdown(rows)}${trackingStart}` };
		}

		const years = await streamData.getAllYears(userId);
		if (years.length === 0) {
			return { reply: `@${display}, no stream hours recorded yet for ${where} — either tracking just started, or that's not a channel I watch.` };
		}

		const list = years.map(({ year, seconds }, i) => {
			const note = (i === 0 && firstSeen) ? ` (tracking started on ${fmtDate(firstSeen)})` : "";
			return `*${year}* —>[${Math.round(seconds / 3600)}h]${note}`;
		}).join(" // ");

		// ninou2, 08.10.2026: "better use the word streaming instead of stream"
		return { reply: `@${display}, ${channel}'s yearly streaming hours history : ${list}` };
	},
	Dynamic_Description: null
});
