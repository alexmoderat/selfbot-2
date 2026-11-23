import { MIN_STREAM_SECONDS, countDaysInYear, daysAgoWithDate, daysInYear, fmtDate, fmtDateTimeUtc, fmtLengthShort, fmtStreamSpanUtc } from "./streamer-streak.ts";

/**
 * Wann ein Channel zuletzt live war (ninou2, 02.10.2026: Alias "ll"), als Daten fuer die Variablen {ll_*} der Custom Commands
 * (aus dem Live-Bot, util/lastlive-data.js). Bevorzugt Start und Laenge des neuesten VODs (minutengenau), sonst die Startzeit
 * des Crons mit zuletzt-live als Ende, sonst nur das Datum; ohne Tracking und ohne VOD Twitchs lastBroadcast. Mehrere VODs am
 * selben Tag werden einzeln aufgelistet. Gerade live: laufender Stream plus der Stream davor. Streamer mit @ genannt.
 * ll_kind: notfound | live | none | untracked | multi | single.
 */
export type LastLiveData = {
	kind: "notfound" | "live" | "none" | "untracked" | "multi" | "single";
	channel: string;
	own: string;
	start?: string;
	length?: string;
	prev?: string;
	year?: string;
	when?: string;
	ago?: string;
	date?: string;
	count?: string;
	sessions?: string;
	total?: string;
	dayword?: string;
};

const streams = () => sb.modules.streamTracking.streamData;

/** " [they streamed 286/365; 1500h soo far this year]": Streamtage und Gesamtstunden des Jahres */
const yearStreamedText = async (userId: string, days: string[], year: number) => {
	const seconds = await streams().getYearSeconds(userId, year).catch(() => null);
	const hours = (seconds) ? `; ${Math.round(seconds / 3600)}h` : "";
	return ` [they streamed ${countDaysInYear(days, year)}/${daysInYear(year)}${hours} soo far this year]`;
};

const describeLive = async (channel: string, userId: string, startedAt: string): Promise<Partial<LastLiveData> & { kind: "live"; }> => {
	const now = new Date();
	const startMs = Date.parse(startedAt);
	if (Number.isNaN(startMs)) {
		return { kind: "live" };
	}

	const today = now.toISOString().slice(0, 10);
	const data: Partial<LastLiveData> & { kind: "live"; } = { kind: "live", start: startedAt.slice(11, 16), length: fmtLengthShort(now.getTime() - startMs) };
	const [days, vods] = await Promise.all([streams().getDays(userId), streams().fetchRecentVods(channel, 5).catch(() => [])]);

	const year = Number(today.slice(0, 4));
	data.year = (days.length > 0) ? await yearStreamedText(userId, days, year) : "";
	const previous = vods.find(i => i.lengthSeconds >= MIN_STREAM_SECONDS && Date.parse(i.createdAt) < startMs - 10 * 60_000);
	if (previous) {
		const previousStart = new Date(previous.createdAt).toISOString();
		const previousEnd = new Date(Date.parse(previous.createdAt) + previous.lengthSeconds * 1000).toISOString();
		data.prev = `, Last live before this current stream was on ${fmtStreamSpanUtc(previousStart, previousEnd)} (${daysAgoWithDate(previousStart.slice(0, 10), today)})`;
		return data;
	}

	const startDay = new Date(startMs).toISOString().slice(0, 10);
	const previousDay = days.filter(i => i < startDay).at(-1);
	data.prev = (previousDay) ? `, Last live before this current stream was on ${fmtDate(previousDay)} (${daysAgoWithDate(previousDay, today)})` : "";
	return data;
};

/** channel = Login des Ziels, current = Login des Channels, in dem der Command laeuft */
export const getLastLive = async (channel: string, current = ""): Promise<LastLiveData> => {
	const own = channel === current;
	const base = { channel, own: (own) ? "this channel" : `#${channel}` };
	const userId = await streams().fetchUserId(channel);
	if (!userId) {
		return { ...base, kind: "notfound" };
	}

	const live = await streams().fetchLiveStreams([userId]);
	const currentStream = live.get(userId);
	if (currentStream) {
		return { ...base, ...(await describeLive(channel, userId, currentStream.startedAt)) };
	}

	const days = await streams().getDays(userId);
	const tracked = days.length > 0;
	// ninou2, 30.10.2026: VODs unter 5 Minuten sind kein Stream
	const vods = (await streams().fetchRecentVods(channel, 5).catch(() => [])).filter(i => i.lengthSeconds >= MIN_STREAM_SECONDS);
	const vod = vods.at(0);

	if (!tracked && !vod) {
		const startedAt = await streams().fetchLastBroadcastStart(channel).catch(() => null);
		if (!startedAt) {
			return { ...base, kind: "none" };
		}

		const iso = new Date(startedAt).toISOString();
		return { ...base, kind: "untracked", when: fmtDateTimeUtc(iso), ago: daysAgoWithDate(iso.slice(0, 10), new Date().toISOString().slice(0, 10)) };
	}

	const last = (tracked) ? days[days.length - 1] : (vod as { createdAt: string; }).createdAt.slice(0, 10);
	const today = new Date().toISOString().slice(0, 10);
	const stored = (tracked) ? await streams().getLastStream(userId) : null;

	let start: string | null = null;
	let end: string | null = null;
	const vodStartMs = (vod) ? Date.parse(vod.createdAt) : Number.NaN;
	const storedStartMs = (stored) ? Date.parse(stored.start) : Number.NaN;
	// Ueber Mitternacht UTC laufende Streams: auch das ENDE gegen den letzten Tag pruefen
	const vodEndDay = (vod) ? new Date(vodStartMs + vod.lengthSeconds * 1000).toISOString().slice(0, 10) : null;
	const storedEndDay = (stored?.seen) ? stored.seen.slice(0, 10) : null;
	const vodMatches = Boolean(vod)
		&& ((vod as { createdAt: string; }).createdAt.slice(0, 10) >= last || (vodEndDay !== null && vodEndDay >= last))
		&& (!stored || Math.abs(vodStartMs - storedStartMs) < 10 * 60_000 || vodStartMs > storedStartMs);

	if (vod && vodMatches) {
		start = new Date(vodStartMs).toISOString();
		end = new Date(vodStartMs + vod.lengthSeconds * 1000).toISOString();
	}
	else if (stored && (stored.start.slice(0, 10) >= last || (storedEndDay !== null && storedEndDay >= last))) {
		start = stored.start;
		end = (stored.seen && stored.seen > stored.start) ? stored.seen : null;
	}

	const when = (start) ? ((end) ? fmtStreamSpanUtc(start, end) : fmtDateTimeUtc(start)) : fmtDate(last);
	const day = (start) ? start.slice(0, 10) : last;
	// ninou2, 03.10.2026: wie viele Tage sie dieses Jahr gestreamt haben (nur getrackte Channels)
	const year = Number(today.slice(0, 4));
	const streamed = (tracked) ? await yearStreamedText(userId, days, year) : "";

	const todaysVods = (vodMatches) ? vods.filter(i => i.createdAt.slice(0, 10) === day) : [];
	if (todaysVods.length > 1) {
		const dayLabel = daysAgoWithDate(day, today);
		const sessions = [...todaysVods]
			.reverse()
			.map((v, i) => {
				const full = fmtStreamSpanUtc(v.createdAt, new Date(Date.parse(v.createdAt) + v.lengthSeconds * 1000).toISOString());
				return `"stream #${i + 1}" ${full.slice(full.indexOf("["))} (${dayLabel})`;
			})
			.join(" , ");
		const totalMs = todaysVods.reduce((total, i) => total + i.lengthSeconds * 1000, 0);
		return {
			...base,
			kind: "multi",
			date: fmtDate(day),
			count: String(todaysVods.length),
			sessions,
			total: fmtLengthShort(totalMs),
			dayword: (day >= today) ? "today" : "that day",
			year: streamed
		};
	}

	return { ...base, kind: "single", when, ago: daysAgoWithDate(day, today), year: streamed };
};

/** Vorlage wie die alte Antwort von !ll (Standard fuer den Command lastlive und zum Anlegen des Custom Commands) */
export const DEFAULT_TEMPLATE
	= "{user}, {if ll_kind=notfound}no Twitch account named \"{ll_channel}\" exists.{/if}"
	+ "{if ll_kind=live}@{ll_channel} is live right now{if ll_start} [{ll_start} UTC to now, ⏱{ll_length}]{ll_prev}{ll_year}{else}.{/if}{/if}"
	+ "{if ll_kind=none}no stream found for {ll_own} (no VODs, never streamed as far as Twitch knows, and it is not tracked).{/if}"
	+ "{if ll_kind=untracked}@{ll_channel} went live last time on {ll_when} ({ll_ago}){/if}"
	+ "{if ll_kind=multi}@{ll_channel} went live last time on {ll_date} for \"{ll_count}\" times : {ll_sessions} , THEY streamed for a total of {ll_total} {ll_dayword}.{ll_year}{/if}"
	+ "{if ll_kind=single}@{ll_channel} went live last time on {ll_when} ({ll_ago}){ll_year}{/if}";
