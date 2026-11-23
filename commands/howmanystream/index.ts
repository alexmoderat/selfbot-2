import { declare } from "../../classes/command.ts";
import { parseMonthYear } from "../../utils/stream-hours.ts";
import { fmtDate } from "../../utils/streamer-streak.ts";

/**
 * Einzelne Streams neben den Streamtagen (ninou2, 03.11.2026: "!howmanystream", "!hms 2026", "has streamed 300 times in 275
 * different days in 2026"). Die Tage reichen weit zurueck, einzelne Streams erst bis zur aeltesten bekannten Teilmenge; fuer das
 * angebrochene Jahr steht das dabei (ninou2, 03.11.2026: "on the year 2026 data only exist for these months").
 */
const ALL_WORDS: ReadonlySet<string> = new Set(["all", "alltime", "total"]);

export default declare({
	Name: "howmanystream",
	Aliases: ["hms"],
	Cooldown: 3000,
	Description: "How many single streams and different days a channel streamed. No argument = current year. Takes a year (\"2026\"), month+year (\"october2026\") or \"all\". Single streams only count since they started being tracked. Defaults to the current channel.",
	Usage: "howmanystream [channel] [year | month<year> | all]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function howmanystream (context, ...args) {
		const display = context.displayName;
		let channelRaw: string | undefined;
		let prefix = String(new Date().getUTCFullYear());
		let label = `in ${prefix}`;
		for (const raw of args) {
			const low = raw.toLowerCase();
			const month = parseMonthYear(low);
			if (ALL_WORDS.has(low)) {
				prefix = "";
				label = "all-time";
			}
			else if (month) {
				prefix = `${month.year}-${String(month.month).padStart(2, "0")}`;
				label = `in ${month.label}`;
			}
			else if (/^\d{4}$/.test(low)) {
				prefix = low;
				label = `in ${low}`;
			}
			else {
				channelRaw ??= raw;
			}
		}

		const channel = (channelRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();
		const userId = await sb.modules.streamTracking.streamData.fetchUserId(channel);
		if (!userId) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const [days, streams] = await Promise.all([sb.modules.streamTracking.streamData.getDays(userId), sb.modules.streamTracking.streamData.countStreams(userId, prefix)]);
		const dayCount = days.filter(i => i.startsWith(prefix)).length;
		const head = `@${display}, ${label}, ${channel} streamed on [${dayCount}] different days`;
		if (!streams.first) {
			return { reply: `${head}, no single streams tracked yet.` };
		}

		const firstDay = streams.first.slice(0, 10);
		if (prefix && firstDay.slice(0, prefix.length) > prefix) {
			return { reply: `${head}, single stream data only exists since ${fmtDate(firstDay)}.` };
		}

		const note = (!prefix || firstDay.startsWith(prefix)) ? ` (data only exists since ${fmtDate(firstDay)})` : "";
		return { reply: `${head}, single streams: [${streams.count}]${note}.` };
	},
	Dynamic_Description: null
});
