import { SupiDate } from "supi-core";

import { getConfig } from "../config.ts";
import { Channel } from "../classes/channel.ts";
import { isAutomatedBanReason } from "../utils/ban-reason.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import type { TwitchPlatform } from "../platforms/twitch.ts";

// Moderations-Kern aus sb-v2: banUser() (src/services/twitch-api.ts) mit dem Pro-Channel-Schalter
// "autoban all" (v2/singletons/autoban-gate.ts), recordModAction() (src/services/mod-actions.js),
// announceBan() (v2/utils/ban-announce.ts) und der Auto-Ban-Zaehler (v2/singletons/ban-counter.ts).
// Neue automatische Ban-Pfade MUESSEN ueber banUser() gehen, sonst greift der Schalter nicht.

const { modLogChannel } = getConfig().values;

export type BanTarget = {
	/** Channel-Objekt, falls der Bot den Channel kennt */
	channel?: Channel | null;
	channelName: string;
	broadcasterId: string;
	userId: string;
	userName: string;
};

type BanOptions = {
	reason: string;
	/** Sekunden; null/undefined = permanenter Ban */
	duration?: number | null;
	/** Status fuer den Ban-Log (REGULAR, BAN EVADER, ...) */
	status?: string;
	/** Ohne Ban-Log-Eintrag (z. B. vanish) */
	skipLog?: boolean;
	/**
	 * Automatischer Ban eines Moduls - zaehlt fuer !autobans/!bansleaderboard (sb-v2: ban-counter.increment()
	 * nur in den Modulen). Handbefehle wie massban/crossban nutzen zwar das "Automated Ban by"-Format, zaehlen aber nicht.
	 */
	automated?: boolean;
};

type ModAction = {
	type: "ban" | "timeout" | "warn";
	username: string;
	channel: string;
	reason: string;
	status: string;
	modName: string;
	ts: number;
};

const MAX_RECENT_ACTIONS = 15;
const DEDUP_WINDOW = 5000; // Bot-eigene Bans kommen kurz danach nochmal ueber Hermes rein
const ANNOUNCE_COOLDOWN = 30_000;
const DEFAULT_BOTBANS_TEMPLATE = "@{username} Auto-Bans in #{channel}: {count} · Global: {global}.";

const recentActions: ModAction[] = [];
const recentlyRecorded = new Map<string, number>();
const announceCooldowns = new Map<string, number>();

const getTwitch = () => sb.Platform.getAsserted("twitch") as TwitchPlatform;
const selfName = () => getTwitch().selfName;

/* ---------- Schalter ---------- */

const channelFlag = async (channelName: string, property: "autobanDisabled" | "crossbanOptIn" | "autobanAnnounce") => {
	const channel = sb.Channel.get(channelName, sb.Platform.get("twitch"));
	if (!channel) {
		return null;
	}

	return await channel.getDataProperty(property);
};

/** "autoban all disable": automatische Bans/Timeouts in diesem Channel unterdruecken */
export const isAutobanDisabled = async (channelName: string) => (await channelFlag(channelName, "autobanDisabled")) === true;

/* ---------- Bannen ---------- */

const postBan = async (target: BanTarget, options: BanOptions) => await core.Got.get("Helix")({
	method: "POST",
	url: "moderation/bans",
	searchParams: { broadcaster_id: target.broadcasterId, moderator_id: getTwitch().selfId },
	json: {
		data: {
			user_id: target.userId,
			reason: options.reason || "AutoMod",
			...((options.duration) ? { duration: options.duration } : {})
		}
	}
});

export type LowTrustTreatment = "restricted" | "active_monitoring" | "no_treatment";

/** Low-Trust-Status setzen (Helix suspicious_users): restricted, active_monitoring oder no_treatment (aufheben) */
export const restrictUser = async (target: BanTarget, treatment: LowTrustTreatment) => {
	const response = await core.Got.get("Helix")({
		method: "PUT",
		url: "moderation/suspicious_users",
		json: {
			broadcaster_id: target.broadcasterId,
			moderator_id: getTwitch().selfId,
			user_id: target.userId,
			treatment
		}
	});

	return response;
};

/** Eingeschraenkte (restricted) User laesst Twitch nicht bannen (422) - erst die Einschraenkung aufheben */
const unrestrict = async (target: BanTarget) => (await restrictUser(target, "no_treatment")).ok;

/** Ban oder Timeout aufheben (Helix DELETE moderation/bans) */
export const unbanUser = async (target: BanTarget) => await core.Got.get("Helix")({
	method: "DELETE",
	url: "moderation/bans",
	searchParams: { broadcaster_id: target.broadcasterId, moderator_id: getTwitch().selfId, user_id: target.userId }
});

const BOT_BAN_WINDOW = 15_000;
const botBans = new Map<string, number>();
const markBotBan = (username: string, channel: string) => {
	const key = `${username.toLowerCase()}@${channel.replace(/^#/, "").toLowerCase()}`;
	const at = Date.now();
	botBans.set(key, at);
	setTimeout(() => (botBans.get(key) === at) && botBans.delete(key), BOT_BAN_WINDOW).unref();
};

/** Hat der Bot diesen Ban/Timeout gerade selbst ausgeloest (Auto-Moderation oder Befehl)? */
export const wasBotBan = (username: string, channel: string) => botBans.has(`${username.toLowerCase()}@${channel.replace(/^#/, "").toLowerCase()}`);

/**
 * Bannt oder timeoutet ueber Helix. Liefert true bei Erfolg.
 * Automatische Gruende (isAutomatedBanReason) werden in Channels mit "autoban all disable" verworfen.
 */
export const banUser = async (target: BanTarget, options: BanOptions): Promise<boolean> => {
	if (isAutomatedBanReason(options.reason) && await isAutobanDisabled(target.channelName)) {
		console.warn(`[moderation] Auto-Ban unterdrueckt (autoban all: disabled in #${target.channelName}): ${target.userName} - ${options.reason}`);
		return false;
	}

	// Vor der Anfrage merken: die PubSub-Meldung kann vor der Antwort ankommen (ban-block sperrt nur Hand-Bans)
	markBotBan(target.userName, target.channelName);
	let response = await postBan(target, options);
	if (response.statusCode === 422) {
		console.warn(`[moderation] ${target.userName} ist in #${target.channelName} eingeschraenkt - aufheben und erneut versuchen`);
		if (await unrestrict(target)) {
			response = await postBan(target, options);
		}
	}

	if (!response.ok) {
		console.warn(`[moderation] Ban fehlgeschlagen [${response.statusCode}]: ${target.userName} in #${target.channelName}`, response.body);
		return false;
	}

	if (!options.skipLog) {
		recordModAction({
			type: (options.duration) ? "timeout" : "ban",
			username: target.userName,
			userId: target.userId,
			channelName: target.channelName,
			channel: target.channel ?? null,
			reason: options.reason,
			status: options.status ?? "REGULAR",
			duration: options.duration ?? null,
			modName: selfName(),
			automated: Boolean(options.automated)
		});
	}

	return true;
};

/**
 * Automatischer Ban eines Moduls samt Ansage: banUser() + announceBan() (+ Auto-Ban-Zaehler-Ansage, wenn automated) -
 * das, was in sb-v2 jedes Modul einzeln nach banUser() aufrief.
 */
export const autoBan = async (target: BanTarget, options: BanOptions & { publicReason: string; }): Promise<boolean> => {
	const ok = await banUser(target, options);
	if (ok) {
		await announceBan(target.channelName, target.userName, options.publicReason, options.duration ?? null);
		if (options.automated && target.channel) {
			await announceAutobanCount(target.channel);
		}
	}

	return ok;
};

/** Ban-Ziel aus Channel-Objekt + Chat-User bauen */
export const targetFromChannel = (channel: Channel, userId: string, userName: string): BanTarget => ({
	channel,
	channelName: channel.Name,
	broadcasterId: channel.Specific_ID ?? "",
	userId,
	userName
});

/** Ban-Ziel fuer beliebige Channels per Login (crossban, massban) */
export const resolveTarget = async (channelName: string, userId: string, userName: string): Promise<BanTarget | null> => {
	const known = sb.Channel.get(channelName, sb.Platform.get("twitch"));
	if (known?.Specific_ID) {
		return targetFromChannel(known, userId, userName);
	}

	const broadcaster = await fetchTwitchUser(channelName);
	return (broadcaster) ? { channel: null, channelName: broadcaster.login, broadcasterId: broadcaster.id, userId, userName } : null;
};

/* ---------- Protokoll ---------- */

type RecordData = {
	type: ModAction["type"];
	username: string;
	userId?: string | null;
	channelName: string;
	channel?: Channel | null;
	reason: string;
	status: string;
	duration?: number | null;
	modName: string;
	automated?: boolean;
};

const dedupKey = (username: string, channel: string) => `${username.toLowerCase()}@${channel.toLowerCase()}`;
const stripHtml = (input: string) => input.replace(/<[^>]*>/g, "");

export const recordModAction = (data: RecordData) => {
	const key = dedupKey(data.username, data.channelName);
	recentlyRecorded.set(key, Date.now());
	setTimeout(() => recentlyRecorded.delete(key), DEDUP_WINDOW).unref();

	recentActions.unshift({
		type: data.type,
		username: stripHtml(data.username),
		channel: stripHtml(data.channelName),
		reason: stripHtml(data.reason),
		status: data.status,
		modName: data.modName,
		ts: Date.now()
	});
	if (recentActions.length > MAX_RECENT_ACTIONS) {
		recentActions.pop();
	}

	void (async () => {
		const row = await core.Query.getRow("selfbot2_data", "Moderation_Ban_Log");
		row.setValues({
			Username: data.username.toLowerCase(),
			User_ID: data.userId ?? null,
			Channel_Name: data.channelName.replace(/^#/, "").toLowerCase(),
			Channel: data.channel?.ID ?? null,
			Type: data.type,
			Duration: data.duration ?? null,
			Reason: data.reason,
			Status: data.status,
			Mod_Name: data.modName,
			Automated: Boolean(data.automated),
			Created: new SupiDate()
		});
		await row.save({ skipLoad: true });
	})().catch((e: unknown) => console.warn("[moderation] Ban-Log fehlgeschlagen", e));
};

/** Wurde die Aktion gerade vom Bot selbst protokolliert? (dann nicht nochmal aus Hermes) */
export const wasRecentlyRecorded = (username: string, channel: string) => recentlyRecorded.has(dedupKey(username, channel));

export const getRecentActions = () => recentActions;

/* ---------- Auto-Ban-Zaehler (sb-v2: ban-counter.ts) ---------- */

export const getAutobanCounts = async (channelName: string | null) => {
	const count = async (channel: string | null) => await core.Query.getRecordset<number | undefined>(rs => {
		rs.select("COUNT(*) AS Count")
			.from("selfbot2_data", "Moderation_Ban_Log")
			.where("Automated = %b", true)
			.where("Mod_Name = %s", selfName())
			.single()
			.flat("Count");

		if (channel) {
			rs.where("Channel_Name = %s", channel);
		}

		return rs;
	});

	// Channel: Zaehlerstand aus sb-v2 (Block 10) - dessen autoban_count liess sich aus dem Ban-Log nicht nachrechnen.
	// Global: alle Bot-Bans im Ban-Log (ninou2, 28.10.2026: "global not 4k" - der alte Global-Zaehler stand bei ~940,
	// das Log kennt ueber 4000), dieselbe Zahl wie bei !whenbotbans global.
	const channelData = (channelName) ? sb.Channel.get(channelName) : null;
	const [channelCount, globalCount, channelBase] = await Promise.all([
		(channelName) ? count(channelName) : Promise.resolve(0),
		getBotBanLogCount(null),
		(channelData) ? channelData.getDataProperty("autobanCountBase") : Promise.resolve(null)
	]);

	return {
		channel: Number(channelCount ?? 0) + Number(channelBase ?? 0),
		global: globalCount
	};
};

/**
 * Bot-Bans mit Datum fuer !whenbotbans (ninou2, 28.10.2026: "!botbans 5", "!botbans global 366"): eigene automatische
 * seit dem Umstieg und die aus sb-v2 uebernommenen, erkennbar am Grund ("... (Automated by alexmoderat)",
 * "Automated ban by alexmoderat - ..."). Eigene Nummerierung - der !botbans-Zaehler (sb-v2-Stand + neue Bans) bleibt,
 * ninou2: "thats why i sugegsted new command name ... we are talking about the original global info command"
 */
const botBanCondition = () => {
	const name = core.Query.escapeString(selfName().toLowerCase());
	return `((Automated = 1 AND Mod_Name = '${name}') OR LOWER(Reason) LIKE '%automated by ${name}%' OR LOWER(Reason) LIKE 'automated ban by ${name}%')`;
};
const channelCondition = (channelName: string | null) => (channelName) ? ` AND Channel_Name = '${core.Query.escapeString(channelName)}'` : "";

export const getBotBanLogCount = async (channelName: string | null) => {
	const rows = await core.Query.raw(`SELECT COUNT(*) AS Total FROM selfbot2_data.Moderation_Ban_Log WHERE ${botBanCondition()}${channelCondition(channelName)}`) as { Total: number | bigint; }[];
	return Number(rows[0]?.Total ?? 0);
};

/** Der N-te Bot-Bann (1 = erster), im Channel oder ueber alle Channels */
export const getNthBotBan = async (n: number, channelName: string | null) => {
	const rows = await core.Query.raw(`
		SELECT Created, Channel_Name FROM selfbot2_data.Moderation_Ban_Log
		WHERE ${botBanCondition()}${channelCondition(channelName)}
		ORDER BY Created ASC, ID ASC
		LIMIT 1 OFFSET ${Math.max(0, Math.trunc(n) - 1)}
	`) as { Created: Date; Channel_Name: string; }[];
	const row = rows[0];
	return (row) ? { created: new Date(row.Created), channel: row.Channel_Name } : null;
};

export const ordinal = (n: number) => {
	const tens = n % 100;
	const suffix = (tens >= 11 && tens <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
	return `${n}${suffix}`;
};

/**
 * ninou2, 28.10.2026: "the 366th bans happened on : DATE , in @username channel" bzw. "the 366th Global ban happened
 * on : DATE , in @username channel"
 */
export const formatNthBotBan = (n: number, created: Date, channel: string, global: boolean) => {
	const date = `${created.toISOString().slice(0, 10)} ${created.toISOString().slice(11, 19)} UTC`;
	return `the ${ordinal(n)}${(global) ? " Global" : ""} ban happened on : ${date} , in @${channel} channel`;
};

/** "<Nummer>" oder "global <Nummer>" -> Antwort mit Datum; null, wenn keine Nummer angegeben ist */
export const answerNthBotBan = async (args: readonly string[], channelName: string, display: string): Promise<string | null> => {
	const isGlobal = args[0]?.toLowerCase() === "global";
	const rawNumber = (isGlobal) ? args[1] : args[0];
	if (rawNumber === undefined || !/^\d+$/.test(rawNumber)) {
		return null;
	}

	const n = Number(rawNumber);
	const ban = (n >= 1) ? await getNthBotBan(n, (isGlobal) ? null : channelName) : null;
	if (!ban) {
		const total = await getBotBanLogCount((isGlobal) ? null : channelName);
		return `@${display}, there are only ${total} dated bans ${(isGlobal) ? "globally" : `in #${channelName}`} so far.`;
	}

	return formatNthBotBan(n, ban.created, ban.channel, isGlobal);
};

export const formatBotbansText = (template: string | null, data: { username: string; channel: string; count: number; global: number; }) => (
	(template || DEFAULT_BOTBANS_TEMPLATE)
		.replace("{username}", data.username)
		.replace("{channel}", data.channel)
		.replace("{count}", String(data.count))
		.replace("{global}", String(data.global))
);

/** Nach jedem automatischen Ban: Ansage im Channel, wenn dort "banannounce on" gesetzt ist (hoechstens alle 30 s) */
export const announceAutobanCount = async (channel: Channel) => {
	if ((await channel.getDataProperty("autobanAnnounce")) !== true) {
		return;
	}

	const now = Date.now();
	if (now - (announceCooldowns.get(channel.Name) ?? 0) < ANNOUNCE_COOLDOWN) {
		return;
	}
	announceCooldowns.set(channel.Name, now);

	const counts = await getAutobanCounts(channel.Name);
	const template = await channel.getDataProperty("botbansText");
	await channel.send(formatBotbansText(template, {
		username: selfName(),
		channel: channel.Name,
		count: counts.channel,
		global: counts.global
	}));
};

/* ---------- Ansagen ---------- */

let modLogBroadcasterId: string | null = null;

/**
 * Ansage automatischer Bans gesammelt im Modlog-Channel (alexmoderat, 15.09.2026: "das wenn mein Bot
 * jemanden autobant das der Bot das in nem Twitch chat schreibt" - "Alexmoderat_modlogs moechte er").
 */
export const announceBan = async (channelName: string, userName: string, reason: string, duration: number | null) => {
	const text = (duration)
		? `⏱️ @${userName} was timed out for ${duration}s in #${channelName} — ${reason}`
		: `🔨 @${userName} was banned in #${channelName} — ${reason}`;

	// Nicht nach Discord: dorthin kommt der Ban ueber discord-mirror (Hermes meldet auch die eigenen Bans)
	await sayModLog(text);
};

/** Ist ein Modlog-Channel eingestellt? (Module ueberspringen Nachrichten aus dem Modlog-Channel selbst) */
export const getModLogChannel = () => modLogChannel;

/**
 * Text in den Modlog-Channel (sb-v2: platform.say(MOD_LOG_CHANNEL, ...)) - Ban-Ansagen, Probelauf-Meldungen der
 * Raid-Erkennung, CatQuery- und Watch-Hinweise. Ohne modLogChannel (Testphase) nur ins Log.
 */
export const sayModLog = async (text: string) => {
	if (!modLogChannel) {
		console.log(`[modlog] ${text}`);
		return;
	}

	try {
		modLogBroadcasterId ??= (await fetchTwitchUser(modLogChannel))?.id ?? null;
		if (modLogBroadcasterId) {
			await getTwitch().sendToBroadcaster(text, modLogBroadcasterId);
		}
	}
	catch (e) {
		console.warn(`[moderation] Nachricht in #${modLogChannel} fehlgeschlagen`, e);
	}
};

/* ---------- Discord ---------- */

/**
 * Betriebs-Warnungen (disk-watch, smartbox-watch) - sb-v2 nutzte dafuer den Haupt-Webhook. Eigener Webhook
 * DISCORD_ALERT_WEBHOOK, sonst der Modlog-Webhook; ohne beide nur ins Log.
 */
export const sendAlert = async (content: string) => {
	const url = process.env.DISCORD_ALERT_WEBHOOK || process.env.DISCORD_MODLOG_WEBHOOK;
	if (!url) {
		console.warn(`[alert] ${content}`);
		return;
	}

	await core.Got.get("Global")({
		method: "POST",
		url,
		json: { content: content.slice(0, 1990) },
		responseType: "text",
		timeout: { request: 5000 }
	}).catch(() => null);
};

let discordRateLimited = 0;
let lastDiscordWarning = 0;

/**
 * Discord-Webhook fuer das Mod-Log (DISCORD_MODLOG_WEBHOOK). Absichtlich nicht abgewartet und ohne Warteschlange,
 * wie sb-v2s discord-mirror: eine spaete Meldung ist weniger wert als eine fehlende. 429 wird gezaehlt und geloggt.
 */
export const sendToDiscord = async (content: string) => {
	const url = process.env.DISCORD_MODLOG_WEBHOOK;
	if (!url) {
		return;
	}

	const response = await core.Got.get("Global")({
		method: "POST",
		url,
		json: { content: content.slice(0, 1990) },
		responseType: "text",
		timeout: { request: 5000 }
	}).catch(() => null);

	if (response?.statusCode === 429) {
		discordRateLimited++;
		if (Date.now() - lastDiscordWarning > 60_000) {
			console.warn(`[discord] Ratelimit: ${discordRateLimited} Nachricht(en) abgewiesen`);
			lastDiscordWarning = Date.now();
			discordRateLimited = 0;
		}
	}
};


/* ---------- Stream-Titel (fuer Phrasen mit Titel-Stichworten) ---------- */

const TITLE_CACHE_MS = 60_000;
const titleCache = new Map<string, { title: string | null; at: number; }>();

/** Aktueller Stream-Titel per Helix, 60 s zwischengespeichert; null = offline oder nicht abrufbar */
export const getStreamTitle = async (broadcasterId: string): Promise<string | null> => {
	const cached = titleCache.get(broadcasterId);
	if (cached && Date.now() - cached.at < TITLE_CACHE_MS) {
		return cached.title;
	}

	const response = await core.Got.get("Helix")<{ data: { title: string; }[]; }>({
		url: "streams",
		searchParams: { user_id: broadcasterId }
	}).catch(() => null);

	const title = response?.body.data?.[0]?.title ?? null;
	titleCache.set(broadcasterId, { title, at: Date.now() });
	return title;
};

/* ---------- Wiederholungstaeter ---------- */

const offenses = new Map<string, { count: number; at: number; }>();

/** Treffer zaehlen; liegt der letzte laenger als windowMs zurueck, faengt die Zaehlung neu an */
export const bumpOffense = (key: string, windowMs: number, now: number = Date.now()) => {
	const previous = offenses.get(key);
	const count = (previous && now - previous.at < windowMs) ? previous.count + 1 : 1;
	offenses.set(key, { count, at: now });
	if (offenses.size > 5000) {
		for (const [k, v] of offenses) {
			if (now - v.at >= windowMs) {
				offenses.delete(k);
			}
		}
	}

	return count;
};

/* ---------- Eskalierende Phrasen (Escalate: 1. Treffer zaehlen, 2. Timeout, ab 3. Ban) ---------- */

// Zaehler verfaellt nach 24 h ohne neuen Treffer, reiner In-Memory-Zaehler.
export const ESCALATE_IDLE = 24 * 60 * 60 * 1000;
const escalation = new Map<string, { count: number; at: number; }>();

export const bumpEscalation = (key: string, now: number = Date.now()) => {
	const previous = escalation.get(key);
	const count = (previous && now - previous.at < ESCALATE_IDLE) ? previous.count + 1 : 1;
	escalation.set(key, { count, at: now });
	return count;
};

export const countActiveEscalations = (now: number = Date.now()) => (
	[...escalation.values()].filter(i => now - i.at < ESCALATE_IDLE).length
);
