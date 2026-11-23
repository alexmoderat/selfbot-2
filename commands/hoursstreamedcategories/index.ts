import { declare } from "../../classes/command.ts";
import { formatCategoryBreakdown, formatCategoryParts } from "../../utils/category-hours.ts";
import { MONTHS, parseMonthYear } from "../../utils/stream-hours.ts";
import { fmtDate } from "../../utils/streamer-streak.ts";
import { replyInChunks } from "../../utils/tracking-format.ts";

/**
 * Wie !hoursstreamed, aber nach Kategorie, aus sb-v2 (ninou2, 13.-23.10.2026). Ohne Argument: laufendes Jahr. Jahr,
 * "july2026", "alltime"/"all"/"total" oder "monthly"/"monthly2026". Volle Liste ueber mehrere Nachrichten statt
 * abzuschneiden (ninou2, 23.10.2026: "ONLY CHANGE WHAT i TELL YOU"), am Ende "/// [Nh TOTAL]", Channel mit @ gepingt.
 */
const MESSAGE_LIMIT = 480;

export default declare({
	Name: "hoursstreamedcategories",
	Aliases: ["hsc"],
	Cooldown: 3000,
	Description: "Hours streamed per category for a channel. No argument = current year. Takes a year (\"2026\"), month+year (\"july2026\"), \"alltime\"/\"all\"/\"total\", or \"monthly\" / \"monthly2026\" for a month-by-month breakdown. Defaults to the current channel.",
	Usage: "hoursstreamedcategories [channel] [year | month<year> | alltime | monthly[year]]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function hoursstreamedcategories (context, ...args) {
		const display = context.displayName;
		const now = new Date();

		let channelRaw: string | undefined;
		let monthSpec: ReturnType<typeof parseMonthYear> = null;
		let explicitYear: number | null = null;
		let monthly = false;
		let allTime = false;
		for (const raw of args) {
			const low = raw.toLowerCase();
			const monthlyYear = low.match(/^monthly(\d{4})$/);
			if (low === "alltime" || low === "all" || low === "total") {
				allTime = true;
			}
			else if (low === "monthly") {
				monthly = true;
			}
			else if (monthlyYear) {
				monthly = true;
				explicitYear = Number(monthlyYear[1]);
			}
			else if (parseMonthYear(raw)) {
				monthSpec = parseMonthYear(raw);
			}
			else if (/^\d{4}$/.test(raw)) {
				explicitYear = Number(raw);
			}
			else {
				channelRaw ??= raw;
			}
		}

		const channel = (channelRaw ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();
		const own = (channel === context.channel?.Name);
		const where = (own) ? "this channel" : `#${channel}`;
		const userId = await sb.modules.streamTracking.streamData.fetchUserId(channel);
		if (!userId) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const year = monthSpec?.year ?? explicitYear ?? now.getUTCFullYear();
		// ninou2, 15.10.2026: Tracking-Start nennen, wenn die Daten nicht am 1. Januar beginnen - tagesgenau, sonst monatsgenau
		const trackingNote = async (y: number) => {
			const firstSeen = await sb.modules.streamTracking.streamData.getCategoryFirstSeen(userId);
			if (firstSeen && Number(firstSeen.slice(0, 4)) === y) {
				return ` (tracking started on ${fmtDate(firstSeen)})`;
			}

			const earliest = await sb.modules.streamTracking.streamData.getCategoryEarliestPeriod(userId);
			if (!earliest) {
				return "";
			}

			const [eYear, eMonth] = earliest.split("-").map(Number);
			return (eYear !== y || eMonth <= 1) ? "" : ` (tracking started in ${MONTHS[eMonth - 1]} ${eYear})`;
		};

		const toMinutes = (rows: { category: string; seconds: number; }[]) => rows.map(i => ({ category: i.category, minutes: Math.round(i.seconds / 60) }));

		if (monthly) {
			const lines: string[] = [];
			let totalSeconds = 0;
			for (let m = 1; m <= 12; m++) {
				const rows = await sb.modules.streamTracking.streamData.getCategoryMonthBreakdown(userId, year, m);
				totalSeconds += rows.reduce((total, i) => total + i.seconds, 0);
				const breakdown = formatCategoryBreakdown(toMinutes(rows));
				if (breakdown) {
					lines.push(`${MONTHS[m - 1]}: ${breakdown}`);
				}
			}

			if (lines.length === 0) {
				return { reply: `@${display}, no tracked hours for ${where} in ${year} — either tracking just started, or that's not a channel I watch.` };
			}

			lines[lines.length - 1] += `${await trackingNote(year)} /// [${Math.round(totalSeconds / 3600)}h TOTAL]`;
			const head = `@${display}, @${channel}'s categories per month in ${year}: `;
			return await replyInChunks(context, packCategoryLines(head, lines, " // "));
		}

		const rows = (allTime)
			? await sb.modules.streamTracking.streamData.getCategoryAllTimeBreakdown(userId)
			: (monthSpec)
				? await sb.modules.streamTracking.streamData.getCategoryMonthBreakdown(userId, monthSpec.year, monthSpec.month)
				: await sb.modules.streamTracking.streamData.getCategoryYearBreakdown(userId, year);

		const label = (allTime) ? "all-time" : (monthSpec) ? monthSpec.label : String(year);
		const parts = formatCategoryParts(toMinutes(rows));
		if (parts.length === 0) {
			return { reply: `@${display}, no tracked hours for ${where}${(allTime) ? "" : ` in ${label}`} — either tracking just started, or that's not a channel I watch.` };
		}

		// ninou2, 23.10.2026: "@ninou2 has streamed ALLTIME (2023-2026)" - erstes und letztes Jahr, bei nur einem Jahr nur das
		let allTimeRange = "";
		if (allTime) {
			const years = await sb.modules.streamTracking.streamData.getCategoryYears(userId);
			if (years.length > 0) {
				const first = years[years.length - 1];
				const last = years[0];
				allTimeRange = (first === last) ? ` (${first})` : ` (${first}-${last})`;
			}
		}

		const totalHours = Math.round(rows.reduce((total, i) => total + i.seconds, 0) / 3600);
		const note = `${(monthSpec || allTime) ? "" : await trackingNote(year)} /// [${totalHours}h TOTAL]`;
		const head = (allTime)
			? `@${display}, @${channel} has streamed ALLTIME${allTimeRange}: `
			: `@${display}, in ${label}, @${channel} has streamed: `;

		// Kategorien einzeln packen; der Hinweis haengt am letzten Stueck, wenn er dort noch passt
		const chunks = packCategoryLines(head, parts, " ");
		const last = chunks.length - 1;
		if (chunks[last].length + note.length > MESSAGE_LIMIT) {
			chunks.push(note.trim());
		}
		else {
			chunks[last] += note;
		}

		return await replyInChunks(context, chunks);
	},
	Dynamic_Description: null
});

/** Wie sb-v2: Kopfzeile nur in der ersten Nachricht, keinen Eintrag zerreissen */
const packCategoryLines = (head: string, lines: readonly string[], separator: string) => {
	const chunks: string[] = [];
	let current = head;
	for (const line of lines) {
		const piece = ((current === head) ? "" : separator) + line;
		if (current.length + piece.length > MESSAGE_LIMIT) {
			chunks.push(current);
			current = line;
		}
		else {
			current += piece;
		}
	}

	chunks.push(current);
	return chunks;
};
