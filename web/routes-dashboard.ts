import { Router, type Response } from "express";

import type { Channel } from "../classes/channel.ts";
import { Filter } from "../classes/filter.ts";
import * as phrases from "../singletons/moderation-phrases.ts";
import * as customCommands from "../singletons/custom-commands.ts";
import { partChannel } from "../singletons/channel-manager.ts";
import { escape, resolveStreamer, watchStreamer, watchTitle } from "../singletons/notifications.ts";
import * as raidNotify from "../singletons/raid-notify.ts";
import * as spamDomains from "../singletons/spam-domains.ts";
import { HANDLE, accountExists, cleanHandle, cleanMessage, cleanTimes } from "../utils/tweet-notify.ts";
import { useCondition } from "../utils/notify-use.ts";
import { MAX_ITEMS, MAX_LEAD_S, MIN_LEAD_S, RAID_TEXT_MAX, cleanItemText, clampLead, defaultText, newItem } from "../utils/raid-notify.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { applyLevel, effectiveLevel, parseLevel, type CommandLevel } from "../utils/command-levels.ts";
import { setAutobanSwitch } from "../singletons/autoban-log.ts";
import { BANPHRASE_REASONS, validateBanphraseReason } from "../utils/ban-reason.ts";
import { isAdminLogin, requireAdmin, requireSession, type SessionRequest } from "./sessions.ts";
import { getConfig } from "../config.ts";
import { loadOtherBotCommands, type ListedCommand } from "../utils/command-listing.ts";
import { query as utilityQuery } from "../utils/utility-db.ts";
import { isGeneralCommand } from "../utils/general-commands.ts";
import { prefixProblem } from "../utils/invocation.ts";
import { blockChanges, isChannelBlock } from "../utils/channel-block.ts";

/**
 * Dashboard-API aus sb-v2s auth-server.ts (/api/me, /api/admin/*, /api/banphrases, /api/commands, /api/settings/*,
 * /api/notify, /api/banwatch, /api/stats) auf die selfbot-Daten abgebildet:
 *   Banphrases       -> Moderation_Phrase (Channel-/globale Ebene)
 *   Custom Commands  -> Custom_Command
 *   Commands an/aus  -> Supibot-Filter (Blacklist, Antwort "None"): ganzer Channel oder einzelner Command
 *   Moderation       -> Channel_Data autobanDisabled, Crossban -> crossbanOptIn
 *   notify/banwatch  -> Notify_Live / Notify_Ban, Admins -> User_Alias_Data administrator
 *   Blacklist        -> manuell verlassene Channels (Mode Inactive, inactive.reason "manual"), die Auto-Join auslaesst
 * Antwortformen wie in sb-v2, damit dashboard.html unveraendert bleiben kann.
 */
type Req = SessionRequest & { params: Record<string, string>; body: Record<string, unknown>; };

const twitch = () => sb.Platform.getAsserted("twitch");
const findChannel = (name: string) => sb.Channel.get(name.toLowerCase(), twitch());
const str = (value: unknown) => (typeof value === "string") ? value : "";

const parseDuration = (value: unknown): number | null | "invalid" => {
	if (value === null || value === undefined || value === "") {
		return null;
	}
	const duration = Number.parseInt(String(value), 10);
	return (Number.isNaN(duration) || duration < 1 || duration > 1_209_600) ? "invalid" : duration;
};

const phraseRows = (list: readonly phrases.ModerationPhrase[]) => list.map(i => ({ id: i.ID, phrase: i.Phrase, reason: i.Reason, duration: i.Duration }));

const issuer = async (req: SessionRequest) => (await sb.User.getOrCreate(req.sess?.username ?? twitch().selfName)).ID;

/* ---------- Commands an/aus per Filter ---------- */

const ownLevel = (command: { Flags: readonly string[]; }): CommandLevel => (command.Flags.includes("mod")) ? "mod" : "everyone";

const channelBlocks = (channel: Channel) => [...Filter.data.values()].filter(i => isChannelBlock(i, { ID: channel.ID, platformId: channel.Platform.ID }));
const commandBlocks = (channel: Channel, command: string) => [...Filter.data.values()].filter(i => i.Type === "Blacklist" && i.Channel === channel.ID
	&& i.Command === command && i.User_Alias === null && i.Invocation === null);

const setBlock = async (existing: Filter[], wanted: boolean, create: () => Promise<unknown>) => {
	const changes = blockChanges(existing, wanted);
	for (const filter of changes.toggle) {
		await filter.toggle();
	}
	if (changes.create) {
		await create();
	}
};

const channelSettings = async (channel: Channel) => ({
	// Eigener Prefix des Channels (ninou2, 24.11.2026: "alex can the prefix be set from the website?"), sonst der Bot-Prefix
	prefix: await sb.Command.getPrefix(channel),
	defaultPrefix: sb.Command.prefix,
	commandsAllowed: !channelBlocks(channel).some(i => i.Active),
	moderation: ((await channel.getDataProperty("autobanDisabled")) === true) ? "disabled" : "automatic",
	crossban: (await channel.getDataProperty("crossbanOptIn")) === true,
	// !add/!remove (7tv) nur fuer den Streamer - wie "7tv access streamer|mods" (ninou2, 29.10.2026: auch im Dashboard)
	sevenTvAccess: ((await channel.getDataProperty("sevenTvStreamerOnly")) === true) ? "streamer" : "mods",
	// ninou2, 13.11.2026: neue globale Badges im Chat melden, standardmaessig aus, eigener Textteil
	badgeAlerts: (await channel.getDataProperty("badgeAlerts"))?.enabled === true,
	badgeAlertsMessage: (await channel.getDataProperty("badgeAlerts"))?.message ?? "",
	// Raid Notify (ninou2, 14.11.2026): standardmaessig aus, danach erscheint der Punkt Raid Notify in den Notifications
	raidNotify: (await raidNotify.getConfig(channel)).enabled,
	raidNotifyActive: await raidActiveCount(channel)
});

// Zahl der eingeschalteten Raid-Benachrichtigungen (0, wenn Raid Notify aus ist) fuer die Seitenleiste
const raidActiveCount = async (channel: Channel) => {
	const config = await raidNotify.getConfig(channel);
	return (config.enabled) ? config.items.filter(i => i.on).length : 0;
};

const applyChannelSettings = async (req: Req, channel: Channel) => {
	const { prefix, commandsAllowed, moderation, crossban, sevenTvAccess, badgeAlerts, badgeAlertsMessage, raidNotify: raidNotifyWanted } = req.body;
	if (typeof prefix === "string") {
		const value = prefix.trim().toLowerCase();
		await channel.setDataProperty("prefix", (!value || value === "reset" || value === sb.Command.prefix.toLowerCase()) ? null : value);
	}
	if (typeof commandsAllowed === "boolean") {
		const by = await issuer(req);
		await setBlock(channelBlocks(channel), !commandsAllowed, () => Filter.create({ Channel: channel.ID, Type: "Blacklist", Response: "None", Issued_By: by }));
	}
	if (moderation === "disabled" || moderation === "automatic") {
		await setAutobanSwitch(channel, "autobanDisabled", moderation === "disabled", (req as SessionRequest).sess?.username ?? "dashboard", "dashboard");
	}
	if (typeof crossban === "boolean") {
		await channel.setDataProperty("crossbanOptIn", crossban);
	}
	if (sevenTvAccess === "streamer" || sevenTvAccess === "mods") {
		await channel.setDataProperty("sevenTvStreamerOnly", sevenTvAccess === "streamer");
	}
	if (typeof badgeAlerts === "boolean" || typeof badgeAlertsMessage === "string") {
		const current = (await channel.getDataProperty("badgeAlerts")) ?? { enabled: false };
		await channel.setDataProperty("badgeAlerts", {
			enabled: (typeof badgeAlerts === "boolean") ? badgeAlerts : current.enabled === true,
			message: (typeof badgeAlertsMessage === "string") ? badgeAlertsMessage.replaceAll(/[\r\n]+/g, " ").trim().slice(0, 200) : (current.message ?? "")
		});
	}
	if (typeof raidNotifyWanted === "boolean") {
		await raidNotify.setEnabled(channel, raidNotifyWanted);
	}
	return await channelSettings(channel);
};

/* ---------- Custom Commands ---------- */

/** Aufrufe je Command im Channel (Command_Execution, seit 23.10.2026) - ninou2, 28.10.2026: auf der Webseite sehen,
 * wie oft die Commands im eigenen Stream benutzt wurden */
const usageCounts = async (channel: Channel) => {
	const [rows, utility] = await Promise.all([
		core.Query.raw(`SELECT Command, COUNT(*) AS Uses FROM selfbot2_core.Command_Execution WHERE Channel = ${channel.ID} GROUP BY Command`) as Promise<{ Command: string; Uses: number | bigint; }[]>,
		utilityQuery<{ Command: string; Uses: number | bigint; }>(`SELECT command AS "Command", COUNT(*) AS "Uses" FROM ${UTILITY_TABLE} WHERE channel = ? GROUP BY command`, [channel.Name])
	]);
	return addUtilityRows(new Map(rows.map(i => [i.Command, Number(i.Uses)])), utility);
};

/** Zuletzt benutzt je Command im Channel (eigene Aufrufe und utility-bot), ISO-Zeit (ninou2, 14.11.2026: Sortierung nach letzter Benutzung) */
const lastUsedCounts = async (channel: Channel) => {
	const [own, utility] = await Promise.all([
		core.Query.raw(`SELECT Command, MAX(Executed) AS Last FROM selfbot2_core.Command_Execution WHERE Channel = ${channel.ID} GROUP BY Command`) as Promise<{ Command: string; Last: Date | null; }[]>,
		utilityQuery<{ Command: string; Last: Date | null; }>(`SELECT command AS "Command", MAX(executed_at) AS "Last" FROM ${UTILITY_TABLE} WHERE channel = ? GROUP BY command`, [channel.Name])
	]);
	const map = new Map<string, number>();
	const add = (name: string, value: Date | null) => {
		const time = (value) ? new Date(value).getTime() : Number.NaN;
		if (!Number.isNaN(time) && time > (map.get(name) ?? 0)) {
			map.set(name, time);
		}
	};
	for (const row of own) {
		add(row.Command, row.Last);
	}
	for (const row of utility) {
		add(ownName(row.Command), row.Last);
	}
	return new Map([...map].map(([name, time]) => [name, new Date(time).toISOString()]));
};

/**
 * Aufrufe des utility-bots (Postgres utility_next, Tabelle command_executions, seit 07.11.2026) zaehlen mit - ninou2, 07.11.2026:
 * "commands tab should include all COMMANDS that the [bot] execute, does not matter if its by [the utility-bot]
 * or if it come from the supibot code". Utility-Namen, die bei uns ein Alias sind, laufen unter unserem Namen.
 */
const UTILITY_TABLE = "command_executions";
/** Unter welchen Namen der utility-bot einen unserer Commands protokolliert haben kann (Name und Aliase) */
const utilityNamesFor = (name: string) => {
	const command = sb.Command.get(name);
	return (command) ? [command.Name, ...command.Aliases].map(i => i.toLowerCase()) : [name.toLowerCase()];
};
const ownName = (name: string) => {
	const lower = name.toLowerCase();
	return sb.Command.get(lower)?.Name ?? lower;
};
const addUtilityRows = (map: Map<string, number>, rows: { Command: string; Uses: number | bigint; }[]) => {
	for (const row of rows) {
		const name = ownName(row.Command);
		map.set(name, (map.get(name) ?? 0) + Number(row.Uses));
	}
	return map;
};

/** Aufrufe je Command ueber alle Channels (ninou2, 07.11.2026: "global" neben den eigenen Uses) */
const globalUsageCounts = async () => {
	const [own, utility] = await Promise.all([
		core.Query.raw("SELECT Command, COUNT(*) AS Uses FROM selfbot2_core.Command_Execution WHERE Command NOT LIKE 'custom:%' GROUP BY Command") as Promise<{ Command: string; Uses: number | bigint; }[]>,
		utilityQuery<{ Command: string; Uses: number | bigint; }>(`SELECT command AS "Command", COUNT(*) AS "Uses" FROM ${UTILITY_TABLE} GROUP BY command`)
	]);
	return addUtilityRows(new Map(own.map(i => [i.Command, Number(i.Uses)])), utility);
};

/** utility-bot-Commands, die der selfbot selbst nicht hat (ohne Owner-Commands) */
const utilityOnlyCommands = (): ListedCommand[] => {
	const dir = getConfig().values.otherBotCommandsDir;
	if (!dir) {
		return [];
	}
	return loadOtherBotCommands(dir).filter(i => i.permission !== "owner" && !sb.Command.get(i.Name) && !i.Aliases.some(j => sb.Command.get(j)));
};

const commandRows = async (channel: Channel) => {
	const uses = await usageCounts(channel);
	return (await customCommands.list(channel)).map(i => ({
		name: i.Name,
		response: i.Response,
		cooldown: i.Cooldown,
		mod_only: Boolean(i.Mod_Only),
		reply: Boolean(i.Reply),
		uses: uses.get(`custom:${channel.ID}:${i.Name.replace(/^!/, "")}`) ?? 0,
		created: i.Created ?? null,
		modified: i.Modified ?? null,
		// allgemeine Bot-Commands stehen im Dashboard im eigenen Tab (ninou2, 24.11.2026)
		general: isGeneralCommand(i.Name)
	}));
};

const commandOptions = (body: Record<string, unknown>) => ({
	Cooldown: Number(body.cooldown ?? 5) || 0,
	Mod_Only: Boolean(body.mod_only),
	Reply: Boolean(body.reply)
});

/* ---------- notify / banwatch ---------- */

const notifyRows = async (channel: Channel) => (await core.Query.raw(`SELECT Streamer_Login, Message, Times, Added, Enabled, (SELECT COUNT(*) FROM selfbot2_data.Notify_Use u WHERE u.Kind = 'live' AND u.Channel = Notify_Live.Channel AND u.User_Alias = 0 AND u.Target = Notify_Live.Streamer_ID) AS Uses FROM selfbot2_data.Notify_Live WHERE Channel = ${channel.ID} ORDER BY Added ASC`) as { Streamer_Login: string; Message: string | null; Times: number; Added: Date; Enabled: number; Uses: number; }[])
	.map(i => ({ streamer: i.Streamer_Login, message: i.Message ?? "", times: cleanTimes(i.Times), added: i.Added, enabled: Boolean(i.Enabled), uses: Number(i.Uses), useList: true, renamable: true }));

// message/times nur setzen, wenn angegeben (undefined = unveraendert), damit das Aendern eines Felds das andere nicht ueberschreibt
const addNotify = async (channel: Channel, streamerLogin: string, message?: string, times?: unknown) => {
	const streamer = await resolveStreamer(streamerLogin);
	if (!streamer) {
		return false;
	}
	const messageValue = (message === undefined) ? "Message" : (message) ? escape(message) : "NULL";
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Notify_Live (Channel, Streamer_ID, Streamer_Login, Message, Times)
		VALUES (${channel.ID}, ${escape(streamer.id)}, ${escape(streamer.login)}, ${(message) ? escape(message) : "NULL"}, ${(times === undefined) ? 1 : cleanTimes(times)})
		ON DUPLICATE KEY UPDATE Streamer_Login = VALUES(Streamer_Login)${(message === undefined) ? "" : `, Message = ${messageValue}`}${(times === undefined) ? "" : `, Times = ${cleanTimes(times)}`}
	`);
	watchStreamer(streamer.id);
	watchTitle(streamer.id);
	return true;
};

/**
 * Streamer eines vorhandenen Eintrags austauschen (ninou2, 03.12.2026: "streamer name clickable/modifiable"), Text, Anzahl,
 * Schalter und Added bleiben. "where" grenzt den Besitzer ein (Channel bzw. Channel + Person). false = schon beantwortet.
 */
const renameStreamer = async (res: Response, table: "Notify_Live" | "Title_Notify", where: string, from: string, to: string) => {
	const streamer = await resolveStreamer(to.toLowerCase().replace(/^[@#]+/, "").trim());
	if (!streamer) {
		res.status(404).json({ error: "streamer not found" });
		return false;
	}
	if (table === "Title_Notify") {
		const optedOut = await core.Query.raw(`SELECT 1 FROM selfbot2_data.Title_Notify_Optout WHERE Streamer_ID = ${escape(streamer.id)}`) as unknown[];
		if (optedOut.length > 0) {
			res.status(409).json({ error: `${streamer.login} opted out of title alerts` });
			return false;
		}
	}
	const taken = await core.Query.raw(`SELECT 1 FROM selfbot2_data.${table} WHERE ${where} AND Streamer_ID = ${escape(streamer.id)} AND Streamer_Login <> ${escape(from)}`) as unknown[];
	if (taken.length > 0) {
		res.status(409).json({ error: `${streamer.login} is already in your list` });
		return false;
	}

	await core.Query.raw(`UPDATE selfbot2_data.${table} SET Streamer_ID = ${escape(streamer.id)}, Streamer_Login = ${escape(streamer.login)} WHERE ${where} AND Streamer_Login = ${escape(from)}`);
	if (table === "Notify_Live") {
		watchStreamer(streamer.id);
	}
	watchTitle(streamer.id);
	return true;
};

const removeNotify = async (channel: Channel, streamer: string) => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Live WHERE Channel = ${channel.ID} AND Streamer_Login = ${escape(streamer.toLowerCase())}`);
};

const banwatchRows = async (channel: Channel | null) => {
	const rows = await core.Query.getRecordset<{ Channel: number; Login: string; Message: string | null; }[]>(rs => {
		rs.select("Channel", "Login", "Message").from("selfbot2_data", "Notify_Ban").orderBy("Added ASC");
		if (channel) {
			rs.where("Channel = %n", channel.ID);
		}
		return rs;
	});
	return rows.map(i => ({ channel: sb.Channel.get(i.Channel)?.Name ?? String(i.Channel), login: i.Login, message: i.Message ?? "" }));
};

const addBanwatch = async (channel: Channel, login: string, message: string) => {
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Notify_Ban (Channel, Login, Message) VALUES (${channel.ID}, ${escape(login.toLowerCase())}, ${(message) ? escape(message) : "NULL"})
		ON DUPLICATE KEY UPDATE Message = VALUES(Message), Notified = NULL
	`);
};

const removeBanwatch = async (channel: Channel, login: string) => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Notify_Ban WHERE Channel = ${channel.ID} AND Login = ${escape(login.toLowerCase())}`);
};

/* ---------- Blacklist / Admins ---------- */

const blacklist = async () => {
	const result = [];
	for (const channel of sb.Channel.data.values()) {
		if (channel.Mode === "Inactive" && (await channel.getDataProperty("inactive"))?.reason === "manual") {
			result.push(channel.Name);
		}
	}
	return result.sort();
};

const admins = async () => {
	const rows = await core.Query.raw(`
		SELECT User_Alias.Name AS Name FROM selfbot2_core.User_Alias_Data
		JOIN selfbot2_core.User_Alias ON User_Alias_Data.User_Alias = User_Alias.ID
		WHERE User_Alias_Data.Property = 'administrator' AND User_Alias_Data.Value = 'true'
		ORDER BY User_Alias.Name ASC
	`) as { Name: string; }[];
	return rows.map(i => i.Name);
};

export const createDashboardRouter = () => {
	const router = Router();
	const route = (handler: (req: Req, res: Response) => Promise<unknown>) => (req: SessionRequest, res: Response) => {
		handler(req as Req, res).catch((e: unknown) => {
			console.warn("[web] Dashboard-Fehler", e);
			res.status(500).json({ error: (e instanceof Error) ? e.message : String(e) });
		});
	};
	const sessionChannel = (req: Req, res: Response) => {
		const channel = findChannel(req.sess?.channel ?? "");
		if (!channel) {
			res.status(404).json({ error: "channel not joined" });
		}
		return channel;
	};
	const paramChannel = (req: Req, res: Response) => {
		const channel = findChannel(req.params.channel ?? "");
		if (!channel) {
			res.status(404).json({ error: "channel not found" });
		}
		return channel;
	};

	router.get("/api/me", requireSession, route(async (req, res) => {
		// prefix: fuer die Usage im Command-Fenster ("!" bei ninou2, sonst "sb ")
		const channel = findChannel(req.sess?.channel ?? "") ?? null;
		const prefix = await sb.Command.getPrefix(channel);
		res.json({ username: req.sess?.username, channel: req.sess?.channel, bot: twitch().selfName, prefix, isAdmin: await isAdminLogin(req.sess?.channel ?? ""), joined: Boolean(channel && channel.Mode !== "Inactive") });
	}));

	/* ---------- admin ---------- */

	router.get("/api/admin/channels", requireSession, requireAdmin, route(async (_req, res) => {
		res.json([...sb.Channel.data.values()]
			.filter(i => i.Platform === twitch())
			.map(i => ({ channel: i.Name, display_name: i.Name }))
			.sort((a, b) => a.channel.localeCompare(b.channel)));
	}));

	router.get("/api/admin/banphrases/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			res.json(phraseRows(phrases.getChannelPhrases(channel.ID)));
		}
	}));

	const addChannelPhrase = async (req: Req, res: Response, channel: Channel | null) => {
		const phrase = str(req.body.phrase).trim();
		const duration = parseDuration(req.body.duration);
		if (!phrase) {
			return res.status(400).json({ error: "phrase required" });
		}
		if (duration === "invalid") {
			return res.status(400).json({ error: "invalid duration (1–1209600s)" });
		}
		const reason = str(req.body.reason).trim();
		const reasonError = validateBanphraseReason(reason, phrase);
		if (reasonError) {
			return res.status(400).json({ error: reasonError });
		}
		await phrases.addPhrase({ channel: channel?.ID ?? null }, { phrase, reason, duration, addedBy: req.sess?.username ?? null });
		return res.json(phraseRows((channel) ? phrases.getChannelPhrases(channel.ID) : phrases.getGlobal()));
	};

	const removeChannelPhrase = async (req: Req, res: Response, channel: Channel | null) => {
		const id = Number.parseInt(req.params.id ?? "", 10);
		const list = (channel) ? phrases.getChannelPhrases(channel.ID) : phrases.getGlobal();
		const phrase = list.find(i => i.ID === id);
		if (Number.isNaN(id)) {
			return res.status(400).json({ error: "invalid id" });
		}
		if (!phrase) {
			return res.status(404).json({ error: "not found" });
		}
		await phrases.removePhrase(phrase);
		return res.json(phraseRows((channel) ? phrases.getChannelPhrases(channel.ID) : phrases.getGlobal()));
	};

	router.post("/api/admin/banphrases/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			await addChannelPhrase(req, res, channel);
		}
	}));
	router.delete("/api/admin/banphrases/:channel/:id", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			await removeChannelPhrase(req, res, channel);
		}
	}));

	router.get("/api/admin/settings/channel/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			res.json(await channelSettings(channel));
		}
	}));
	router.post("/api/admin/settings/channel/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			res.json(await applyChannelSettings(req, channel));
		}
	}));

	const commandRoutes = (prefix: string, pick: (req: Req, res: Response) => Channel | null | undefined, guards: ((...args: never[]) => unknown)[]) => {
		const handlers = guards as unknown as [];
		router.get(prefix, ...handlers, route(async (req, res) => {
			const channel = pick(req, res);
			if (channel) {
				res.json(await commandRows(channel));
			}
		}));
		router.post(prefix, ...handlers, route(async (req, res) => {
			const channel = pick(req, res);
			if (!channel) {
				return;
			}
			const name = str(req.body.name).toLowerCase().replace(/^!/, "");
			const response = str(req.body.response);
			if (!name || !response) {
				res.status(400).json({ error: "name and response required" });
				return;
			}
			const existing = await customCommands.get(channel, `!${name}`);
			if (existing) {
				await customCommands.edit(existing, response, commandOptions(req.body));
			}
			else {
				await customCommands.add(channel, `!${name}`, response, commandOptions(req.body));
			}
			res.json(await commandRows(channel));
		}));
		router.put(`${prefix}/:name`, ...handlers, route(async (req, res) => {
			const channel = pick(req, res);
			if (!channel) {
				return;
			}
			const existing = await customCommands.get(channel, req.params.name ?? "");
			if (existing) {
				// Umbenennen (ninou2, 14.11.2026: "clicking edit should let u edit the command name too"): nur freie, gueltige Namen
				let newName: string | null = null;
				if (req.body.newName !== undefined && req.body.newName !== null) {
					newName = `!${str(req.body.newName).toLowerCase().replace(/^!+/, "")}`;
					if (!/^![a-z0-9_-]{1,30}$/.test(newName)) {
						res.status(400).json({ error: "invalid name" });
						return;
					}
					if (newName !== existing.Name.toLowerCase() && await customCommands.get(channel, newName)) {
						res.status(409).json({ error: `!${newName.slice(1)} already exists` });
						return;
					}
				}
				await customCommands.edit(existing, str(req.body.response) || existing.Response, commandOptions(req.body), newName);
			}
			res.json(await commandRows(channel));
		}));
		router.delete(`${prefix}/:name`, ...handlers, route(async (req, res) => {
			const channel = pick(req, res);
			if (!channel) {
				return;
			}
			const existing = await customCommands.get(channel, req.params.name ?? "");
			if (existing) {
				await customCommands.remove(existing);
			}
			res.json(await commandRows(channel));
		}));
	};

	commandRoutes("/api/admin/commands/:channel", paramChannel, [requireSession, requireAdmin]);
	commandRoutes("/api/commands", sessionChannel, [requireSession]);

	// Grund-Auswahl fuer die Banphrase-Formulare
	router.get("/api/banphrase-reasons", requireSession, route(async (_req, res) => {
		res.json(BANPHRASE_REASONS);
	}));

	router.get("/api/admin/global-banphrases", requireSession, requireAdmin, route(async (_req, res) => {
		res.json(phraseRows(phrases.getGlobal()));
	}));
	router.post("/api/admin/global-banphrases", requireSession, requireAdmin, route(async (req, res) => {
		await addChannelPhrase(req, res, null);
	}));
	router.delete("/api/admin/global-banphrases/:id", requireSession, requireAdmin, route(async (req, res) => {
		await removeChannelPhrase(req, res, null);
	}));

	/* ---------- eigener Channel ---------- */

	router.get("/api/banphrases", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			res.json(phraseRows(phrases.getChannelPhrases(channel.ID)));
		}
	}));
	router.post("/api/banphrases", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			await addChannelPhrase(req, res, channel);
		}
	}));
	router.delete("/api/banphrases/:id", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			await removeChannelPhrase(req, res, channel);
		}
	}));

	// ninou2, 07.11.2026: "N uses" anklicken -> welche User den Command im eigenen Channel wie oft benutzt haben
	router.get("/api/command-users", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const name = String(req.query.name ?? "").replace(/^!/, "").toLowerCase();
		if (!/^[a-z0-9_-]{1,50}$/.test(name)) {
			res.status(400).json({ error: "Unknown command." });
			return;
		}
		// ninou2, 07.11.2026: orangener "global"-Kasten -> nur Gesamtzahl ueber alle Channels und die eigene Zahl,
		// "does not tell other users names or channels, just the total global use [of] the command and the user global use"
		// ninou2, 07.11.2026 (Leaderboard): "when [clicking] the command it show a leaderboard with users use",
		// "like a global command use across all channels" - Rangliste der User ueber alle Channels, beide Bots
		if (req.query.global === "1" && req.query.list === "1") {
			const [own, utility] = await Promise.all([
				core.Query.raw(`
					SELECT u.Name AS Name, COUNT(*) AS Uses
					FROM selfbot2_core.Command_Execution e JOIN selfbot2_core.User_Alias u ON u.ID = e.User_Alias
					WHERE e.Command = '${core.Query.escapeString(name)}'
					GROUP BY e.User_Alias
				`) as Promise<{ Name: string; Uses: number | bigint; }[]>,
				utilityQuery<{ Name: string; Uses: number | bigint; }>(`SELECT username AS "Name", COUNT(*) AS "Uses" FROM ${UTILITY_TABLE} WHERE command = ANY(?) GROUP BY username`, [utilityNamesFor(name)])
			]);
			const merged = new Map<string, number>();
			for (const row of [...own, ...utility]) {
				const user = row.Name.toLowerCase();
				merged.set(user, (merged.get(user) ?? 0) + Number(row.Uses));
			}
			res.json([...merged].map(([user, uses]) => ({ user, uses }))
				.sort((x, y) => y.uses - x.uses || x.user.localeCompare(y.user))
				.slice(0, 200));
			return;
		}

		if (req.query.global === "1") {
			const login = core.Query.escapeString((req as SessionRequest).sess?.username?.toLowerCase() ?? "");
			const [[own], [utility]] = await Promise.all([
				core.Query.raw(`
					SELECT COUNT(*) AS Total, COALESCE(SUM(u.Name = '${login}'), 0) AS Mine
					FROM selfbot2_core.Command_Execution e JOIN selfbot2_core.User_Alias u ON u.ID = e.User_Alias
					WHERE e.Command = '${core.Query.escapeString(name)}'
				`) as Promise<{ Total: number | bigint; Mine: number | bigint | string; }[]>,
				utilityQuery<{ Total: number | bigint; Mine: number | bigint | string; }>(`SELECT COUNT(*) AS "Total", COUNT(*) FILTER (WHERE username = ?) AS "Mine" FROM ${UTILITY_TABLE} WHERE command = ANY(?)`, [login, utilityNamesFor(name)])
			]);
			res.json({
				total: Number(own?.Total ?? 0) + Number(utility?.Total ?? 0),
				mine: Number(own?.Mine ?? 0) + Number(utility?.Mine ?? 0)
			});
			return;
		}

		const custom = (req.query.custom === "1");
		const command = (custom) ? `custom:${channel.ID}:${name}` : name;
		const [rows, utility] = await Promise.all([
			core.Query.raw(`
				SELECT u.Name AS Name, COUNT(*) AS Uses
				FROM selfbot2_core.Command_Execution e JOIN selfbot2_core.User_Alias u ON u.ID = e.User_Alias
				WHERE e.Channel = ${channel.ID} AND e.Command = '${core.Query.escapeString(command)}'
				GROUP BY e.User_Alias
			`) as Promise<{ Name: string; Uses: number | bigint; }[]>,
			(custom)
				? Promise.resolve([] as { Name: string; Uses: number | bigint; }[])
				: utilityQuery<{ Name: string; Uses: number | bigint; }>(`SELECT username AS "Name", COUNT(*) AS "Uses" FROM ${UTILITY_TABLE} WHERE channel = ? AND command = ANY(?) GROUP BY username`, [channel.Name, utilityNamesFor(name)])
		]);
		const merged = new Map<string, number>();
		for (const row of [...rows, ...utility]) {
			const user = row.Name.toLowerCase();
			merged.set(user, (merged.get(user) ?? 0) + Number(row.Uses));
		}
		res.json([...merged].map(([user, uses]) => ({ user, uses }))
			.sort((a, b) => b.uses - a.uses || a.user.localeCompare(b.user))
			.slice(0, 200));
	}));

	// ninou2, 07.11.2026: "a global leaderboard [of] the commands uses by all users" - nur Commands und Zahlen, keine Namen
	router.get("/api/command-leaderboard", requireSession, route(async (_req, res) => {
		const globalUses = await globalUsageCounts();
		const prefix = sb.Command.prefix;
		const known = new Map<string, string>();
		for (const command of sb.Command.data.values()) {
			if (!command.Flags.includes("owner")) {
				known.set(command.Name, (command.Flags.includes("no-prefix")) ? "!" : `${prefix} `);
			}
		}
		for (const command of utilityOnlyCommands()) {
			known.set(command.Name, "!");
		}
		// ninou2, 07.11.2026: "directly next to the command name add alias (the one most used by the users)", z.B. "botwebsite (!bw)"
		const [ownInv, utilityInv] = await Promise.all([
			core.Query.raw("SELECT Command, LOWER(Invocation) AS Invocation, COUNT(*) AS Uses FROM selfbot2_core.Command_Execution WHERE Command NOT LIKE 'custom:%' AND Invocation IS NOT NULL GROUP BY Command, LOWER(Invocation)") as Promise<{ Command: string; Invocation: string; Uses: number | bigint; }[]>,
			utilityQuery<{ Command: string; Invocation: string; Uses: number | bigint; }>(`SELECT command AS "Command", invocation AS "Invocation", COUNT(*) AS "Uses" FROM ${UTILITY_TABLE} WHERE invocation IS NOT NULL GROUP BY command, invocation`)
		]);
		const invocations = new Map<string, Map<string, number>>();
		for (const row of [...ownInv, ...utilityInv.map(i => ({ ...i, Command: ownName(i.Command) }))]) {
			const perCommand = invocations.get(row.Command) ?? new Map<string, number>();
			perCommand.set(row.Invocation, (perCommand.get(row.Invocation) ?? 0) + Number(row.Uses));
			invocations.set(row.Command, perCommand);
		}
		const topAlias = (name: string) => {
			const top = [...(invocations.get(name) ?? [])].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
			return (top && top[0] !== name) ? top[0] : null;
		};

		res.json([...globalUses]
			.filter(([name, uses]) => known.has(name) && uses > 0)
			.map(([name, uses]) => ({ name, prefix: known.get(name), alias: topAlias(name), uses }))
			.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)));
	}));

	router.get("/api/settings/commands", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const [uses, globalUses, lastUsed] = await Promise.all([usageCounts(channel), globalUsageCounts(), lastUsedCounts(channel).catch(() => new Map<string, string>())]);
		const levels = (await channel.getDataProperty("commandLevels")) ?? {};
		res.json([...sb.Command.data.values()]
			.filter(i => !i.Flags.includes("owner"))
			.map(i => ({
				name: i.Name,
				uses: uses.get(i.Name) ?? 0,
				lastUsed: lastUsed.get(i.Name) ?? null,
				globalUses: globalUses.get(i.Name) ?? 0,
				aliases: i.Aliases,
				description: i.Description,
				usage: i.Usage,
				noPrefix: i.Flags.includes("no-prefix"),
				permission: i.permission,
				// ninou2, 29.10.2026: Rechte-Stufe je Command, wie "perm <command> everyone|mods|streamer"
				level: effectiveLevel(ownLevel(i), levels[i.Name]),
				disabled: commandBlocks(channel, i.Name).some(f => f.Active),
				external: false
			}))
			// Commands, die nur der utility-bot kann: mit Zahlen, aber ohne Level/An-Aus (die steuert der selfbot nicht)
			.concat(utilityOnlyCommands().map(i => ({
				name: i.Name,
				uses: uses.get(i.Name) ?? 0,
				lastUsed: lastUsed.get(i.Name) ?? null,
				globalUses: globalUses.get(i.Name) ?? 0,
				aliases: i.Aliases,
				description: i.Description,
				usage: i.Usage,
				noPrefix: true,
				permission: (i.permission === "mod") ? "mod" : "everyone",
				level: (i.permission === "mod") ? "mod" : "everyone",
				disabled: false,
				external: true
			})) as never[])
			.sort((a, b) => a.name.localeCompare(b.name)));
	}));
	router.post("/api/settings/commands", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const command = sb.Command.get(str(req.body.command).toLowerCase());
		if (!command) {
			res.status(404).json({ error: "unknown command" });
			return;
		}
		if (command.Flags.includes("owner")) {
			res.status(403).json({ error: "not self-service" });
			return;
		}
		if (req.body.level !== undefined) {
			const level = parseLevel(str(req.body.level));
			const updated = (level) ? applyLevel((await channel.getDataProperty("commandLevels")) ?? {}, command.Name, ownLevel(command), level) : null;
			if (!updated) {
				res.status(400).json({ error: "invalid level" });
				return;
			}
			await channel.setDataProperty("commandLevels", updated);
			res.json({ name: command.Name, level: effectiveLevel(ownLevel(command), updated[command.Name]) });
			return;
		}
		const disabled = Boolean(req.body.disabled);
		const by = await issuer(req);
		await setBlock(commandBlocks(channel, command.Name), disabled, () => Filter.create({ Channel: channel.ID, Command: command.Name, Type: "Blacklist", Response: "None", Issued_By: by }));
		res.json({ name: command.Name, disabled });
	}));

	router.get("/api/settings/channel", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			res.json(await channelSettings(channel));
		}
	}));
	router.post("/api/settings/channel", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			const wanted = (typeof req.body.prefix === "string") ? req.body.prefix.trim().toLowerCase() : null;
			if (wanted && wanted !== "reset" && wanted !== sb.Command.prefix.toLowerCase()) {
				const problem = prefixProblem(wanted);
				if (problem) {
					res.status(400).json({ error: `that prefix doesn't work: ${problem}` });
					return;
				}
			}

			res.json(await applyChannelSettings(req, channel));
		}
	}));

	/* ---------- titlenotify / tweetnotify ---------- */
	// ninou2, 27.10./13.11.2026: Alarme gehoeren der Person, die sie angelegt hat, nicht dem Channel: "everything should be account
	// related and not shared", "even if the command is created from another chat, it should only show [to] the person ... his
	// own notifications on the website". Die Seite zeigt deshalb alle Alarme der angemeldeten Person (ueber alle Channels, in
	// denen sie welche angelegt hat); die Meldung selbst erscheint in dem Channel, in dem der Alarm angelegt wurde.
	const channelLabel = (channelId: number) => sb.Channel.get(channelId)?.Name ?? String(channelId);

	const titleNotifyRows = async (userAlias: number) => (await core.Query.raw(`SELECT Channel, Streamer_Login, Message, Times, Added, Enabled, (SELECT COUNT(*) FROM selfbot2_data.Notify_Use u WHERE u.Kind = 'title' AND u.Channel = Title_Notify.Channel AND u.User_Alias = Title_Notify.User_Alias AND u.Target = Title_Notify.Streamer_ID) AS Uses FROM selfbot2_data.Title_Notify WHERE User_Alias = ${userAlias}`) as { Channel: number; Streamer_Login: string; Message: string | null; Times: number; Added: Date; Enabled: number; Uses: number; }[])
		.map(i => ({ streamer: i.Streamer_Login, times: cleanTimes(i.Times), channel: channelLabel(i.Channel), message: i.Message ?? "", added: i.Added, enabled: Boolean(i.Enabled), uses: Number(i.Uses), useList: true, renamable: true }))
		.sort((a, b) => a.streamer.localeCompare(b.streamer) || a.channel.localeCompare(b.channel));

	const tweetNotifyRows = async (userAlias: number) => (await core.Query.raw(`SELECT Channel, Account, Message, Times, Added, Enabled, (SELECT COUNT(*) FROM selfbot2_data.Notify_Use u WHERE u.Kind = 'tweet' AND u.Channel = Tweet_Notify.Channel AND u.User_Alias = Tweet_Notify.User_Alias AND u.Target = Tweet_Notify.Account) AS Uses FROM selfbot2_data.Tweet_Notify WHERE User_Alias = ${userAlias}`) as { Channel: number; Account: string; Message: string | null; Times: number; Added: Date; Enabled: number; Uses: number; }[])
		.map(i => ({ account: i.Account, times: cleanTimes(i.Times), channel: channelLabel(i.Channel), message: i.Message ?? "", added: i.Added, enabled: Boolean(i.Enabled), uses: Number(i.Uses), useList: true, renamable: true }))
		.sort((a, b) => a.account.localeCompare(b.account) || a.channel.localeCompare(b.channel));

	// Nur die mitgeschickten Felder aendern: message und/oder times (Klick auf den Text oder die Anzahl in der Tabelle)
	const bodyFields = (body: Record<string, unknown>) => {
		const parts: string[] = [];
		if (body.message !== undefined) {
			const message = cleanMessage(body.message);
			parts.push(`Message = ${(message) ? escape(message) : "NULL"}`);
		}
		if (body.times !== undefined) {
			parts.push(`Times = ${cleanTimes(body.times)}`);
		}
		return parts;
	};

	// Kanalname aus der URL -> Channel-ID (nur Channels, in denen der Bot ist)
	const urlChannelId = (req: Req) => findChannel(String(req.params.channel ?? "").toLowerCase())?.ID ?? null;

	// Klick auf "uses": wann die Meldung ausgeloest wurde (ninou2, 03.12.2026); nur eigene Eintraege
	const useTimes = async (condition: string) => (await core.Query.raw(`SELECT Used, Detail FROM selfbot2_data.Notify_Use WHERE ${condition} ORDER BY Used ASC`) as { Used: Date; Detail: string | null; }[])
		.map(i => ({ used: i.Used, detail: i.Detail }));
	const targetOf = async (table: "Notify_Live" | "Title_Notify", where: string, login: string) => {
		const rows = await core.Query.raw(`SELECT Streamer_ID FROM selfbot2_data.${table} WHERE ${where} AND Streamer_Login = ${escape(login.toLowerCase())}`) as { Streamer_ID: string; }[];
		return rows[0]?.Streamer_ID ?? null;
	};

	router.get("/api/notify/:streamer/uses", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const target = await targetOf("Notify_Live", `Channel = ${channel.ID}`, String(req.params.streamer ?? ""));
		res.json((target === null) ? [] : await useTimes(useCondition("live", String(channel.ID), "0", escape(target))));
	}));
	router.get("/api/titlenotify/:streamer/:channel/uses", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		const target = (channelId === null) ? null : await targetOf("Title_Notify", `Channel = ${channelId} AND User_Alias = ${me}`, String(req.params.streamer ?? ""));
		res.json((target === null) ? [] : await useTimes(useCondition("title", String(channelId), String(me), escape(target))));
	}));
	router.get("/api/tweetnotify/:account/:channel/uses", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		res.json((channelId === null) ? [] : await useTimes(useCondition("tweet", String(channelId), String(me), escape(cleanHandle(String(req.params.account ?? ""))))));
	}));

	router.get("/api/titlenotify", requireSession, route(async (req, res) => {
		res.json(await titleNotifyRows(await issuer(req)));
	}));
	router.get("/api/tweetnotify", requireSession, route(async (req, res) => {
		res.json(await tweetNotifyRows(await issuer(req)));
	}));

	router.post("/api/titlenotify", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const login = str(req.body.streamer).toLowerCase().replace(/^[@#]+/, "").trim();
		const streamer = (login) ? await resolveStreamer(login) : null;
		if (!streamer) {
			res.status(404).json({ error: "streamer not found" });
			return;
		}
		const optedOut = await core.Query.raw(`SELECT 1 FROM selfbot2_data.Title_Notify_Optout WHERE Streamer_ID = ${escape(streamer.id)}`) as unknown[];
		if (optedOut.length > 0) {
			res.status(409).json({ error: `${streamer.login} opted out of title alerts` });
			return;
		}
		watchTitle(streamer.id);
		const me = await issuer(req);
		const message = cleanMessage(req.body.message);
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Title_Notify (Channel, Streamer_ID, Streamer_Login, User_Alias, Message, Times)
			VALUES (${channel.ID}, ${escape(streamer.id)}, ${escape(streamer.login)}, ${me}, ${(message) ? escape(message) : "NULL"}, ${cleanTimes(req.body.times)})
			ON DUPLICATE KEY UPDATE Message = VALUES(Message), Times = VALUES(Times), Enabled = 1
		`);
		res.json(await titleNotifyRows(me));
	}));
	router.post("/api/tweetnotify", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const account = cleanHandle(str(req.body.account));
		const exists = HANDLE.test(account) && await accountExists(account);
		if (exists === null) {
			res.status(503).json({ error: "couldn't check this account on X right now, try again in a few minutes" });
			return;
		}
		else if (!exists) {
			res.status(404).json({ error: "account not found or has no public tweets" });
			return;
		}
		const me = await issuer(req);
		const message = cleanMessage(req.body.message);
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Tweet_Notify (Channel, Account, User_Alias, Message, Times)
			VALUES (${channel.ID}, ${escape(account)}, ${me}, ${(message) ? escape(message) : "NULL"}, ${cleanTimes(req.body.times)})
			ON DUPLICATE KEY UPDATE Message = VALUES(Message), Times = VALUES(Times), Enabled = 1
		`);
		res.json(await tweetNotifyRows(me));
	}));

	router.put("/api/titlenotify/:streamer/:channel", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		const fields = bodyFields(req.body);
		// An/Aus-Schalter (ninou2, 03.12.2026)
		if (typeof req.body.enabled === "boolean") {
			fields.push(`Enabled = ${(req.body.enabled) ? 1 : 0}`);
		}
		if (channelId !== null && fields.length > 0) {
			await core.Query.raw(`UPDATE selfbot2_data.Title_Notify SET ${fields.join(", ")} WHERE Channel = ${channelId} AND User_Alias = ${me} AND Streamer_Login = ${escape(String(req.params.streamer ?? "").toLowerCase())}`);
		}
		const rename = str(req.body.streamer).trim();
		if (channelId !== null && rename && !await renameStreamer(res, "Title_Notify", `Channel = ${channelId} AND User_Alias = ${me}`, String(req.params.streamer ?? "").toLowerCase(), rename)) {
			return;
		}
		res.json(await titleNotifyRows(me));
	}));
	router.put("/api/tweetnotify/:account/:channel", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		const fields = bodyFields(req.body);
		if (typeof req.body.enabled === "boolean") {
			fields.push(`Enabled = ${(req.body.enabled) ? 1 : 0}`);
		}
		if (channelId !== null && fields.length > 0) {
			await core.Query.raw(`UPDATE selfbot2_data.Tweet_Notify SET ${fields.join(", ")} WHERE Channel = ${channelId} AND User_Alias = ${me} AND Account = ${escape(cleanHandle(String(req.params.account ?? "")))}`);
		}
		// Account in der Tabelle anklicken und aendern (ninou2, 03.12.2026)
		const from = cleanHandle(String(req.params.account ?? ""));
		const to = cleanHandle(str(req.body.account));
		if (channelId !== null && to && to !== from) {
			const exists = HANDLE.test(to) && await accountExists(to);
			if (exists === null) {
				res.status(503).json({ error: "couldn't check this account on X right now, try again in a few minutes" });
				return;
			}
			else if (!exists) {
				res.status(404).json({ error: "account not found or has no public tweets" });
				return;
			}

			const where = `Channel = ${channelId} AND User_Alias = ${me}`;
			const taken = await core.Query.raw(`SELECT 1 FROM selfbot2_data.Tweet_Notify WHERE ${where} AND Account = ${escape(to)}`) as unknown[];
			if (taken.length > 0) {
				res.status(409).json({ error: `@${to} is already in your list` });
				return;
			}

			await core.Query.raw(`UPDATE selfbot2_data.Tweet_Notify SET Account = ${escape(to)} WHERE ${where} AND Account = ${escape(from)}`);
		}
		res.json(await tweetNotifyRows(me));
	}));

	router.delete("/api/titlenotify/:streamer/:channel", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		if (channelId !== null) {
			await core.Query.raw(`DELETE FROM selfbot2_data.Title_Notify WHERE Channel = ${channelId} AND User_Alias = ${me} AND Streamer_Login = ${escape(String(req.params.streamer ?? "").toLowerCase())}`);
		}
		res.json(await titleNotifyRows(me));
	}));
	router.delete("/api/tweetnotify/:account/:channel", requireSession, route(async (req, res) => {
		const me = await issuer(req);
		const channelId = urlChannelId(req);
		if (channelId !== null) {
			await core.Query.raw(`DELETE FROM selfbot2_data.Tweet_Notify WHERE Channel = ${channelId} AND User_Alias = ${me} AND Account = ${escape(cleanHandle(String(req.params.account ?? "")))}`);
		}
		res.json(await tweetNotifyRows(me));
	}));

	/* ---------- raid notify ---------- */
	// ninou2, 14.11.2026: "Raid notification on/off, off by default at the BOT commands, then ... a new title in the notification
	// section named Raid Notify", danach eine Tabelle mit mehreren Benachrichtigungen (Schalter, Zeit, Text Standard/eigen, Anzahl).
	// Sind alle aus oder entfernt, schaltet sich Raid Notify selbst aus (der Punkt verschwindet wieder).
	const raidNotifyState = async (channel: Channel) => {
		const config = await raidNotify.getConfig(channel);
		const rows = await core.Query.raw(`SELECT User_Alias FROM selfbot2_data.Raid_Subscriber WHERE Channel = ${channel.ID}`) as { User_Alias: number; }[];
		const subscribers: string[] = [];
		for (const row of rows) {
			const user = await sb.User.get(row.User_Alias);
			if (user) {
				subscribers.push(user.Name);
			}
		}
		return {
			enabled: config.enabled,
			items: config.items.map(i => ({ ...i, custom: i.text !== null, text: i.text ?? defaultText(i.seconds), uses: config.uses[String(i.seconds)] ?? 0 })),
			minSeconds: MIN_LEAD_S,
			maxSeconds: MAX_LEAD_S,
			maxItems: MAX_ITEMS,
			subscribers: subscribers.sort((a, b) => a.localeCompare(b))
		};
	};

	const raidRoute = (change: (channel: Channel, req: Req) => Promise<string | null>) => route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const error = await change(channel, req);
		if (error) {
			res.status(400).json({ error });
			return;
		}
		res.json(await raidNotifyState(channel));
	});

	router.get("/api/raidnotify", requireSession, raidRoute(async () => null));
	router.post("/api/raidnotify/items", requireSession, raidRoute(async (channel) => {
		let tooMany = false;
		await raidNotify.updateItems(channel, (items) => {
			if (items.length >= MAX_ITEMS) {
				tooMany = true;
				return items;
			}
			return [...items, newItem(Math.max(0, ...items.map(i => i.id)) + 1)];
		});
		return (tooMany) ? `At most ${MAX_ITEMS} raid notifications.` : null;
	}));
	router.put("/api/raidnotify/items/:id", requireSession, raidRoute(async (channel, req) => {
		const id = Number(req.params.id);
		const { on, seconds, text, times } = (req.body ?? {}) as { on?: unknown; seconds?: unknown; text?: unknown; times?: unknown; };
		await raidNotify.updateItems(channel, items => items.map((item) => {
			if (item.id !== id) {
				return item;
			}
			const next = { ...item };
			if (typeof on === "boolean") {
				next.on = on;
			}
			if (seconds !== undefined) {
				next.seconds = clampLead(seconds);
			}
			if (text !== undefined) {
				// null / leer = Standardtext
				next.text = cleanItemText(text);
			}
			if (times !== undefined) {
				next.times = cleanTimes(times);
			}
			return next;
		}));
		return null;
	}));
	router.delete("/api/raidnotify/items/:id", requireSession, raidRoute(async (channel, req) => {
		const id = Number(req.params.id);
		await raidNotify.updateItems(channel, items => items.filter(i => i.id !== id));
		return null;
	}));
	router.post("/api/raidnotify/test", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const result = await raidNotify.sendTest(channel, req.sess?.username ?? channel.Name);
		if ("error" in result) {
			res.status(400).json({ error: result.error });
			return;
		}
		res.json(result);
	}));

	/* ---------- spam domains (Admin) ---------- */
	// Gelernte Spam-Domains (alexmoderat, 10.11.2026), im Dashboard unter Admin -> Spam Domains, dort entfernbar
	const spamDomainRows = async () => (await spamDomains.list()).map(i => ({
		domain: i.Domain,
		learnedBy: i.Learned_By,
		channel: i.Source_Channel,
		user: i.Source_User,
		message: i.Source_Message,
		created: i.Created,
		hits: i.Hits ?? 0,
		lastHit: i.Last_Hit
	}));
	router.get("/api/admin/spam-domains", requireSession, requireAdmin, route(async (_req, res) => {
		res.json(await spamDomainRows());
	}));
	router.delete("/api/admin/spam-domains/:domain", requireSession, requireAdmin, route(async (req, res) => {
		await spamDomains.remove(req.params.domain ?? "");
		res.json(await spamDomainRows());
	}));

	/* ---------- notify / banwatch ---------- */

	router.get("/api/notify", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			res.json(await notifyRows(channel));
		}
	}));
	router.post("/api/notify", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const streamer = str(req.body.streamer).trim();
		if (!streamer) {
			res.status(400).json({ error: "streamer required" });
			return;
		}
		if (!await addNotify(channel, streamer, (req.body.message === undefined) ? undefined : str(req.body.message).trim(), req.body.times)) {
			res.status(404).json({ error: "streamer not found" });
			return;
		}
		res.json(await notifyRows(channel));
	}));
	router.put("/api/notify/:streamer", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const login = String(req.params.streamer ?? "").toLowerCase();
		const rename = str(req.body.streamer).trim();
		if (typeof req.body.enabled === "boolean") {
			await core.Query.raw(`UPDATE selfbot2_data.Notify_Live SET Enabled = ${(req.body.enabled) ? 1 : 0} WHERE Channel = ${channel.ID} AND Streamer_Login = ${escape(login)}`);
		}
		else if (!rename) {
			res.status(400).json({ error: "enabled or streamer required" });
			return;
		}
		else if (!await renameStreamer(res, "Notify_Live", `Channel = ${channel.ID}`, login, rename)) {
			return;
		}
		res.json(await notifyRows(channel));
	}));
	router.delete("/api/notify/:streamer", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			await removeNotify(channel, req.params.streamer ?? "");
			res.json(await notifyRows(channel));
		}
	}));

	router.get("/api/admin/notify/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			res.json(await notifyRows(channel));
		}
	}));
	router.post("/api/admin/notify/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (!channel) {
			return;
		}
		const streamer = str(req.body.streamer).trim();
		if (!streamer) {
			res.status(400).json({ error: "streamer required" });
			return;
		}
		if (!await addNotify(channel, streamer, (req.body.message === undefined) ? undefined : str(req.body.message).trim(), req.body.times)) {
			res.status(404).json({ error: "streamer not found" });
			return;
		}
		res.json(await notifyRows(channel));
	}));
	router.delete("/api/admin/notify/:channel/:streamer", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			await removeNotify(channel, req.params.streamer ?? "");
			res.json(await notifyRows(channel));
		}
	}));

	// Der Bot-Besitzer sieht alle Eintraege, alle anderen nur den eigenen Channel (wie sb-v2)
	const ownerView = async (req: Req) => (req.sess?.channel === twitch().selfName) ? await banwatchRows(null) : await banwatchRows(findChannel(req.sess?.channel ?? ""));
	router.get("/api/banwatch", requireSession, route(async (req, res) => {
		res.json(await ownerView(req));
	}));
	router.post("/api/banwatch", requireSession, route(async (req, res) => {
		const login = str(req.body.login).trim();
		if (!login) {
			res.status(400).json({ error: "login required" });
			return;
		}
		const isOwner = req.sess?.channel === twitch().selfName;
		const channel = findChannel((isOwner && str(req.body.channel)) ? str(req.body.channel) : (req.sess?.channel ?? ""));
		if (!channel) {
			res.status(404).json({ error: "channel not joined" });
			return;
		}
		await addBanwatch(channel, login, str(req.body.message).trim());
		res.json(await ownerView(req));
	}));
	router.delete("/api/banwatch/:channel/:login", requireSession, route(async (req, res) => {
		const isOwner = req.sess?.channel === twitch().selfName;
		const channel = findChannel((isOwner) ? (req.params.channel ?? "") : (req.sess?.channel ?? ""));
		if (channel) {
			await removeBanwatch(channel, req.params.login ?? "");
		}
		res.json(await ownerView(req));
	}));
	router.delete("/api/banwatch/:login", requireSession, route(async (req, res) => {
		const channel = findChannel(req.sess?.channel ?? "");
		if (channel) {
			await removeBanwatch(channel, req.params.login ?? "");
		}
		res.json(await banwatchRows(channel ?? null));
	}));

	router.get("/api/admin/banwatch/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			res.json(await banwatchRows(channel));
		}
	}));
	router.post("/api/admin/banwatch/:channel", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (!channel) {
			return;
		}
		const login = str(req.body.login).trim();
		if (!login) {
			res.status(400).json({ error: "login required" });
			return;
		}
		await addBanwatch(channel, login, str(req.body.message).trim());
		res.json(await banwatchRows(channel));
	}));
	router.delete("/api/admin/banwatch/:channel/:login", requireSession, requireAdmin, route(async (req, res) => {
		const channel = paramChannel(req, res);
		if (channel) {
			await removeBanwatch(channel, req.params.login ?? "");
			res.json(await banwatchRows(channel));
		}
	}));

	/* ---------- Blacklist / Admins ---------- */

	router.get("/api/admin/blacklist", requireSession, requireAdmin, route(async (_req, res) => {
		res.json(await blacklist());
	}));
	router.post("/api/admin/blacklist", requireSession, requireAdmin, route(async (req, res) => {
		const login = str(req.body.channel).toLowerCase().replace(/^#/, "").trim();
		if (!login) {
			res.status(400).json({ error: "channel required" });
			return;
		}
		let channel = findChannel(login);
		if (!channel) {
			const user = await fetchTwitchUser(login);
			if (!user) {
				res.status(404).json({ error: "channel not found" });
				return;
			}
			channel = await sb.Channel.add(user.login, twitch(), "Inactive", user.id);
			await channel.setDataProperty("inactive", { reason: "manual", since: new Date().toISOString(), previousMode: "Write" });
		}
		else if (channel.Mode !== "Inactive") {
			await partChannel(channel);
		}
		else {
			await channel.setDataProperty("inactive", { reason: "manual", since: new Date().toISOString(), previousMode: "Write" });
		}
		res.json(await blacklist());
	}));
	router.delete("/api/admin/blacklist/:channel", requireSession, requireAdmin, route(async (req, res) => {
		// Wie sb-v2: nur die Sperre aufheben, Auto-Join holt den Channel dann wieder, wenn der Bot dort Mod ist
		const channel = findChannel(req.params.channel ?? "");
		if (channel && (await channel.getDataProperty("inactive"))?.reason === "manual") {
			await channel.setDataProperty("inactive", null);
		}
		res.json(await blacklist());
	}));

	router.get("/api/admin/admins", requireSession, requireAdmin, route(async (_req, res) => {
		res.json(await admins());
	}));
	router.post("/api/admin/admins", requireSession, requireAdmin, route(async (req, res) => {
		const username = str(req.body.username).toLowerCase().trim();
		if (!username) {
			res.status(400).json({ error: "username required" });
			return;
		}
		const user = await sb.User.getOrCreate(username);
		await user.setDataProperty("administrator", true);
		res.json(await admins());
	}));
	router.delete("/api/admin/admins/:username", requireSession, requireAdmin, route(async (req, res) => {
		// Wie "admin remove" im Chat: sich selbst austragen geht nicht (Xyqra, 17.11.2026: hat sich selbst entfernt
		// und kam danach nicht mehr an die Admin-Seite)
		const username = String(req.params.username).toLowerCase();
		if (username === String(req.sess?.channel ?? "").toLowerCase()) {
			res.status(400).json({ error: "You can't remove yourself." });
			return;
		}
		const user = await sb.User.get(username);
		if (user) {
			await user.setDataProperty("administrator", null);
		}
		res.json(await admins());
	}));

	router.get("/api/stats", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		res.json({
			banphrases: phrases.getChannelPhrases(channel.ID).length,
			// eigene Custom Commands und allgemeine Channel Commands getrennt (ninou2, 24.11.2026: falsche Zahl beim ersten Oeffnen)
			commands: (await customCommands.list(channel)).filter(i => !isGeneralCommand(i.Name)).length,
			generalCommands: (await customCommands.list(channel)).filter(i => isGeneralCommand(i.Name)).length,
			notify: (await notifyRows(channel)).length,
			// ninou2, 28.10.2026: Zahl am Title-Notify-Tab stand bis zum Anklicken auf 0
			titlenotify: (await titleNotifyRows(await issuer(req))).length,
			tweetnotify: (await tweetNotifyRows(await issuer(req))).length,
			banwatch: (await banwatchRows(channel)).length,
			raidNotify: (await raidNotify.getConfig(channel)).enabled,
			raidNotifyActive: await raidActiveCount(channel)
		});
	}));

	return router;
};
