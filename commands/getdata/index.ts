import { declare } from "../../classes/command.ts";
import { streamData } from "../../singletons/stream-tracking.ts";
import { uploadToOwnHaste } from "../../utils/haste.ts";
import { formatStreamExport, hasExportData } from "../../utils/stream-export.ts";

/**
 * Alle gespeicherten Stream-Daten eines Channels als Text-Link (ninou2, 03.11.2026: "!gt xqc", dann "it should be !gd", "not !gt"; "it give
 * a TXT file with all info", "so we [have] it as backup"). Fuer jeden nutzbar. Roh-Ansicht, damit der Link direkt eine
 * Textdatei ist.
 */
export default declare({
	Name: "getdata",
	Aliases: ["gd"],
	Cooldown: 30000,
	Description: "Gives a link to a text file with everything stored about a channel's streams: days, hours, streaks and categories. Defaults to the current channel.",
	Usage: "getdata [channel]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function getdata (context, channelRaw) {
		const display = context.displayName;
		const channel = (channelRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();
		const where = (channel === context.channel?.Name) ? "this channel" : `#${channel}`;
		const userId = await streamData.fetchUserId(channel);
		if (!userId) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const [days, years, categoryAllTime, categoryYearList] = await Promise.all([
			streamData.getDays(userId),
			streamData.getAllYears(userId),
			streamData.getCategoryAllTimeBreakdown(userId),
			streamData.getCategoryYears(userId)
		]);
		if (!hasExportData({ days, years, categoryAllTime })) {
			return { reply: `@${display}, nothing stored for ${where} yet — either tracking just started, or that's not a channel I watch.` };
		}

		const sortedYears = years.toSorted((a, b) => a.year - b.year);
		const months = (await Promise.all(sortedYears.map(async ({ year }) => (
			(await streamData.getMonthlyBreakdown(userId, year)).map(i => ({ year, ...i }))
		)))).flat();
		const categoryYears = await Promise.all(categoryYearList.map(async year => ({
			year,
			rows: await streamData.getCategoryYearBreakdown(userId, year)
		})));

		const text = formatStreamExport({
			channel,
			generatedAt: new Date().toISOString(),
			days,
			years: sortedYears,
			months,
			categoryYears,
			categoryAllTime
		});

		const link = (await uploadToOwnHaste(text).catch(() => null))?.replace(/^(https:\/\/paste\.alexmoderat\.eu)\//, "$1/raw/");
		if (!link) {
			return { reply: `@${display}, the upload failed, try again later.` };
		}

		return { reply: `@${display}, stream data for @${channel}: ${link}` };
	},
	Dynamic_Description: null
});
