import { baseUrl } from "./user-tokens.ts";
import { getStreamInfo, type LiveInfo, type OfflineInfo } from "./stream-info.ts";
import { getTopGames, getTopStreams } from "./top-data.ts";
import { getUserData, type UserData } from "./user-data.ts";
import { getLastLive, type LastLiveData } from "./lastlive-data.ts";
import { getViewerStreak, type ViewerStreakData } from "./viewerstreak-data.ts";
import { getStalk, type StalkData } from "./stalk-data.ts";

/**
 * Variablen und Bedingungen fuer Custom Commands (aus dem Live-Bot, util/live-variables.js). Werte werden nur geholt, wenn
 * die Variable im Text vorkommt, und je Aufruf einmal (Helix/GQL), auch wenn sie mehrfach vorkommt.
 *
 *   {arg1} {arg2} {args}                  - Woerter nach dem Command (ohne @/#, klein), leer wenn keine
 *   {si_*}                                - Stream-Infos von {arg1} oder dem Channel; si_kind: live | offline | notfound | error
 *                                           si_target si_error si_name si_viewers si_game si_uptime si_bitrate si_fps si_resolution
 *                                           si_clips si_title si_thumb si_offline si_last_game si_last_title
 *   {u_*}                                 - Account-Infos von {arg1}; u_kind: usage | notfound | banned | ok
 *                                           u_login u_name u_display u_id u_color u_roles u_roles_c u_followers u_bio u_bio_c
 *                                           u_created u_last_live_ago u_tail u_tail_c u_ban_type u_available u_restricted
 *   {top_games}                           - Top-10-Kategorien auf Twitch
 *   {ts_kind} {ts_list}                   - Top-10-Streams, optional einer Kategorie ({args}); ts_kind: nogame | empty | ok
 *   {live_count} {live_list} {live_viewers} - gerade live unter den Channels des Bots, Liste "@x [2h] // @y [15m]"
 *   {bot_url}                             - Basis-Link der Bot-Website
 *
 * Dazu {ll_*} (zuletzt live), {vs_*} (Watch-Streak), {s_*} (zuletzt gesehen), {record_*} und {viewers_record*} (Rekorde aus dem Cron live-record).
 * {s_*} (zuletzt gesehen, aus den Chat-Meta-Daten) und weitere Gruppen koennen ueber registerVariable() ergaenzt werden. Bedingungen: {if name}...{else}...{/if}, {if name=wert}, {if name!=wert} (wahr = nicht leer und nicht 0),
 * verschachtelbar. Unbekannte Variablen bleiben unveraendert im Text stehen.
 */
export type VariableContext = {
	/** Channel des Aufrufs (Standardziel fuer {si_*}) */
	channel: string;
	twitchId?: string | null;
	sender?: { name: string; } | null;
	msg?: string;
	/** Je Aufruf geteilte Zwischenergebnisse, damit z. B. alle {si_*} nur einen Abruf brauchen */
	memo: Map<string, unknown>;
};
export type VariableResolver = (args: string[], ctx: VariableContext) => Promise<string>;

/** ninou2, 07.11.2026: "make it like this : @alexmoderat [34h] // @pearsbott [17h] //" */
export const SEPARATOR = " // ";

/** "@ninou2 [2h]" - volle Stunden, unter einer Stunde Minuten ("[15m]"); laengste zuerst */
export const formatLiveList = (streams: readonly { login: string; startedAt: string; }[], now: number = Date.now()) => (
	streams
		.map(i => ({ login: i.login, minutes: Math.max(0, Math.floor((now - new Date(i.startedAt).getTime()) / 60_000)) }))
		.sort((a, b) => b.minutes - a.minutes || a.login.localeCompare(b.login))
		.map(i => `@${i.login} [${(i.minutes < 60) ? `${i.minutes}m` : `${Math.floor(i.minutes / 60)}h`}]`)
);

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st, 22nd, 23rd ... */
export const ordinal = (n: number) => {
	const tens = n % 100;
	if (tens >= 11 && tens <= 13) {
		return `${n}th`;
	}

	return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
};

/** "the 18th november 2026 at 16:02 UTC" */
export const formatRecordDate = (date: string | number | Date) => {
	const d = new Date(date);
	const month = d.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }).toLowerCase();
	const time = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
	return `the ${ordinal(d.getUTCDate())} ${month} ${d.getUTCFullYear()} at ${time} UTC`;
};

export const argOf = (args: readonly string[], i: number) => (args[i] ?? "").replace(/^[@#]+/, "");

type StreamData =
	| { target: string; kind: "live"; info: LiveInfo; }
	| { target: string; kind: "offline"; info: OfflineInfo; }
	| { target: string; kind: "notfound"; info?: undefined; }
	| { target: string; kind: "error"; error: string; info?: undefined; };

const streamData = async (args: string[], ctx: VariableContext): Promise<StreamData> => {
	if (!ctx.memo.has("si")) {
		const target = argOf(args, 0).toLowerCase() || ctx.channel || "";
		let data: { kind: "live"; info: LiveInfo; } | { kind: "offline"; info: OfflineInfo; } | { kind: "notfound"; } | { kind: "error"; error: string; };
		try {
			const info = await getStreamInfo(target);
			data = (info) ? (info.live ? { kind: "live", info } : { kind: "offline", info }) : { kind: "notfound" };
		}
		catch (e) {
			data = { kind: "error", error: (e instanceof Error) ? e.message : String(e) };
		}
		ctx.memo.set("si", { target, ...data } as StreamData);
	}

	return ctx.memo.get("si") as StreamData;
};
const siField = (read: (data: StreamData) => unknown): VariableResolver => async (args, ctx) => String(read(await streamData(args, ctx)) ?? "");

const userData = async (args: string[], ctx: VariableContext): Promise<UserData> => {
	if (!ctx.memo.has("u")) {
		ctx.memo.set("u", await getUserData(argOf(args, 0).toLowerCase().trim()));
	}

	return ctx.memo.get("u") as UserData;
};
const uField = (key: keyof UserData): VariableResolver => async (args, ctx) => String((await userData(args, ctx))[key] ?? "");

const lastLive = async (args: string[], ctx: VariableContext): Promise<LastLiveData> => {
	if (!ctx.memo.has("ll")) {
		ctx.memo.set("ll", await getLastLive(argOf(args, 0).toLowerCase() || ctx.channel || "", ctx.channel));
	}

	return ctx.memo.get("ll") as LastLiveData;
};
const llField = (key: keyof LastLiveData): VariableResolver => async (args, ctx) => String((await lastLive(args, ctx))[key] ?? "");

const viewerStreak = async (args: string[], ctx: VariableContext): Promise<ViewerStreakData> => {
	if (!ctx.memo.has("vs")) {
		ctx.memo.set("vs", await getViewerStreak({ userRaw: args[0], channelName: ctx.channel, channelId: ctx.twitchId, senderName: ctx.sender?.name }));
	}

	return ctx.memo.get("vs") as ViewerStreakData;
};
const vsField = (key: keyof ViewerStreakData): VariableResolver => async (args, ctx) => String((await viewerStreak(args, ctx))[key] ?? "");

const stalk = async (args: string[], ctx: VariableContext): Promise<StalkData> => {
	if (!ctx.memo.has("s")) {
		ctx.memo.set("s", await getStalk({ userRaw: argOf(args, 0), senderName: ctx.sender?.name, hasChannel: Boolean(ctx.channel) }));
	}

	return ctx.memo.get("s") as StalkData;
};
const sField = (key: keyof StalkData): VariableResolver => async (args, ctx) => String((await stalk(args, ctx))[key] ?? "");

const recordDate = (achieved: unknown) => (achieved) ? formatRecordDate(new Date(Number((achieved as { valueOf (): number; }).valueOf()))) : "never";

const topStreams = async (args: string[], ctx: VariableContext) => {
	if (!ctx.memo.has("ts")) {
		ctx.memo.set("ts", await getTopStreams(args.join(" ").trim()));
	}

	return ctx.memo.get("ts") as Awaited<ReturnType<typeof getTopStreams>>;
};

/** Helix streams fuer eine Liste von User-IDs (je 100) */
export const fetchLiveStreams = async (ids: readonly string[]) => {
	const result: { login: string; startedAt: string; viewers: number; }[] = [];
	for (let i = 0; i < ids.length; i += 100) {
		const response = await core.Got.get("Helix")<{ data: { user_login: string; started_at: string; viewer_count: number; }[]; }>({
			url: "streams",
			searchParams: new URLSearchParams([...ids.slice(i, i + 100).map(id => ["user_id", id]), ["first", "100"]])
		});
		if (!response.ok) {
			throw new Error(`Helix streams: ${response.statusCode}`);
		}

		for (const stream of response.body.data ?? []) {
			result.push({ login: stream.user_login, startedAt: stream.started_at, viewers: stream.viewer_count ?? 0 });
		}
	}

	return result;
};

const liveStreams = async () => await fetchLiveStreams(
	sb.Channel.getJoinableForPlatform(sb.Platform.getAsserted("twitch")).map(i => i.Specific_ID).filter((i): i is string => Boolean(i))
);

const USER_FIELDS: Record<string, keyof UserData> = {
	kind: "kind", login: "login", name: "name", display: "display", id: "id", color: "color", roles: "roles", roles_c: "rolesCompact",
	followers: "followers", bio: "bio", bio_c: "bioCompact", created: "created", last_live_ago: "lastLiveAgo", tail: "tail",
	tail_c: "tailCompact", ban_type: "banType", available: "available", restricted: "restricted"
};

export const VARIABLES: Record<string, VariableResolver> = {
	...Object.fromEntries((["kind", "channel", "own", "start", "length", "prev", "year", "when", "ago", "date", "count", "sessions", "total", "dayword"] as const).map(key => [`ll_${key}`, llField(key)])),
	...Object.fromEntries((["kind", "hint", "login", "channel", "value", "seen", "best"] as const).map(key => [`vs_${key}`, vsField(key)])),
	...Object.fromEntries((["kind", "emote", "first", "who", "ago", "channel", "text"] as const).map(key => [`s_${key}`, sField(key)])),
	record_count: async () => String((await sb.modules.channelStats.getRecord("live_channels"))?.Value ?? 0),
	record_date: async () => recordDate((await sb.modules.channelStats.getRecord("live_channels"))?.Achieved),
	record_channels: async () => ((await sb.modules.channelStats.getRecord("live_channels"))?.Channels ?? [])
		.map(i => (typeof i === "string") ? i : i.login).sort((a, b) => a.localeCompare(b)).map(i => `@${i}`).join(" "),
	viewers_record: async () => String((await sb.modules.channelStats.getRecord("live_viewers"))?.Value ?? 0),
	viewers_record_date: async () => recordDate((await sb.modules.channelStats.getRecord("live_viewers"))?.Achieved),
	viewers_record_channels: async () => ((await sb.modules.channelStats.getRecord("live_viewers"))?.Channels ?? [])
		.map(i => (typeof i === "string") ? `@${i}` : `@${i.login} [${i.viewers}]`).join(SEPARATOR),
	...Object.fromEntries(Object.entries(USER_FIELDS).map(([name, key]) => [`u_${name}`, uField(key)])),
	top_games: async () => await getTopGames(),
	ts_kind: async (args, ctx) => (await topStreams(args, ctx)).kind,
	ts_list: async (args, ctx) => (await topStreams(args, ctx)).list ?? "",
	si_kind: siField(d => d.kind),
	si_target: siField(d => d.target),
	si_error: siField(d => (d.kind === "error") ? d.error : ""),
	si_name: siField(d => d.info?.displayName),
	si_viewers: siField(d => (d.kind === "live") ? d.info.viewers : ""),
	si_game: siField(d => (d.kind === "live") ? d.info.gameName : ""),
	si_uptime: siField(d => (d.kind === "live") ? d.info.uptime : ""),
	si_bitrate: siField(d => (d.kind === "live") ? d.info.hls?.bitrate : ""),
	si_fps: siField(d => (d.kind === "live") ? d.info.hls?.fps : ""),
	si_resolution: siField(d => (d.kind === "live") ? d.info.hls?.resolution : ""),
	si_clips: siField(d => (d.kind === "live") ? d.info.clipCount : ""),
	si_title: siField(d => (d.kind === "live") ? d.info.title : ""),
	si_thumb: siField(d => (d.kind === "live") ? d.info.thumb : ""),
	si_offline: siField(d => (d.kind === "offline") ? d.info.offlineSince : ""),
	si_last_game: siField(d => (d.kind === "offline") ? d.info.lastGame : ""),
	si_last_title: siField(d => (d.kind === "offline") ? d.info.lastTitle : ""),
	arg1: async args => argOf(args, 0).toLowerCase(),
	arg2: async args => argOf(args, 1).toLowerCase(),
	args: async args => args.join(" "),
	bot_url: async () => baseUrl(),
	live_count: async () => String((await liveStreams()).length),
	live_list: async () => formatLiveList(await liveStreams()).join(SEPARATOR),
	live_viewers: async () => String((await liveStreams()).reduce((sum, i) => sum + i.viewers, 0))
};

/** Weitere Variablen anmelden (Stream-Tracking: ll_*, vs_*, s_*, record_*) */
export const registerVariable = (name: string, resolver: VariableResolver) => {
	VARIABLES[name.toLowerCase()] = resolver;
};

const IF_BLOCK = /\{if (\w+)(?:(!?=)([^}]*))?\}((?:(?!\{if )[\s\S])*?)(?:\{else\}((?:(?!\{if )[\s\S])*?))?\{\/if\}/;

/**
 * Ersetzt Bedingungen und Variablen. Erst die Bedingungen, dann die Werte in einem Durchgang - ein Wert (z. B. ein
 * Streamtitel mit "{if") wird nie als Vorlage gelesen.
 */
export const resolveVariables = async (text: string, args: string[] = [], context: Partial<Omit<VariableContext, "memo">> = {}) => {
	const ctx: VariableContext = { channel: context.channel ?? "", twitchId: context.twitchId, sender: context.sender, msg: context.msg, memo: new Map() };
	const names = [...new Set([...text.matchAll(/\{(?:if )?(\w+)[}=!]/g)].map(i => i[1].toLowerCase()))].filter(i => i in VARIABLES);
	const values = new Map<string, string>();
	for (const name of names) {
		values.set(name, await VARIABLES[name](args, ctx));
	}

	let out = text;
	for (let guard = 0; guard < 200 && IF_BLOCK.test(out); guard++) {
		out = out.replace(IF_BLOCK, (_all, name: string, op: string | undefined, expected: string | undefined, body: string, otherwise = "") => {
			const value = values.get(name.toLowerCase());
			const truthy = (op) ? (value ?? "") === expected : Boolean(value) && value !== "0";
			return ((op === "!=") ? !truthy : truthy) ? body : otherwise;
		});
	}

	return out.replaceAll(/\{(\w+)\}/g, (all, name: string) => values.get(name.toLowerCase()) ?? all);
};
