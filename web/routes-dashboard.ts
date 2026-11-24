import { Router, type Response } from "express";

import type { Channel } from "../classes/channel.ts";
import { Filter } from "../classes/filter.ts";
import * as phrases from "../singletons/moderation-phrases.ts";
import * as customCommands from "../singletons/custom-commands.ts";
import { partChannel } from "../singletons/channel-manager.ts";
import { escape, resolveStreamer, watchStreamer, watchTitle } from "../singletons/notifications.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { applyLevel, effectiveLevel, parseLevel, type CommandLevel } from "../utils/command-levels.ts";
import { setAutobanSwitch } from "../singletons/autoban-log.ts";
import { BANPHRASE_REASONS, validateBanphraseReason } from "../utils/ban-reason.ts";
import { isAdminLogin, requireAdmin, requireSession, type SessionRequest } from "./sessions.ts";
import { getConfig } from "../config.ts";
import { loadOtherBotCommands, type ListedCommand } from "../utils/command-listing.ts";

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

const channelBlock = (channel: Channel) => [...Filter.data.values()].find(i => i.Type === "Blacklist" && i.Channel === channel.ID
	&& i.Command === null && i.User_Alias === null && i.Invocation === null && i.Platform === null);
const ownLevel = (command: { Flags: readonly string[]; }): CommandLevel => (command.Flags.includes("mod")) ? "mod" : "everyone";
const commandBlock = (channel: Channel, command: string) => [...Filter.data.values()].find(i => i.Type === "Blacklist" && i.Channel === channel.ID
	&& i.Command === command && i.User_Alias === null && i.Invocation === null);

const setBlock = async (existing: Filter | undefined, wanted: boolean, create: () => Promise<unknown>) => {
	if (existing) {
		if (existing.Active !== wanted) {
			await existing.toggle();
		}
	}
	else if (wanted) {
		await create();
	}
};

const channelSettings = async (channel: Channel) => ({
	commandsAllowed: !channelBlock(channel)?.Active,
	moderation: ((await channel.getDataProperty("autobanDisabled")) === true) ? "disabled" : "automatic",
	crossban: (await channel.getDataProperty("crossbanOptIn")) === true,
	// !add/!remove (7tv) nur fuer den Streamer - wie "7tv access streamer|mods" (ninou2, 29.10.2026: auch im Dashboard)
	sevenTvAccess: ((await channel.getDataProperty("sevenTvStreamerOnly")) === true) ? "streamer" : "mods"
});

const applyChannelSettings = async (req: Req, channel: Channel) => {
	const { commandsAllowed, moderation, crossban, sevenTvAccess } = req.body;
	if (typeof commandsAllowed === "boolean") {
		const by = await issuer(req);
		await setBlock(channelBlock(channel), !commandsAllowed, () => Filter.create({ Channel: channel.ID, Type: "Blacklist", Response: "None", Issued_By: by }));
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
	return await channelSettings(channel);
};

/* ---------- Custom Commands ---------- */

/** Aufrufe je Command im Channel (Command_Execution, seit 23.10.2026) - ninou2, 28.10.2026: auf der Webseite sehen,
 * wie oft die Commands im eigenen Stream benutzt wurden */
const usageCounts = async (channel: Channel) => {
	const [rows, utility] = await Promise.all([
		core.Query.raw(`SELECT Command, COUNT(*) AS Uses FROM selfbot2_core.Command_Execution WHERE Channel = ${channel.ID} GROUP BY Command`) as Promise<{ Command: string; Uses: number | bigint; }[]>,
		core.Query.raw(`SELECT command AS Command, COUNT(*) AS Uses FROM ${UTILITY_TABLE} WHERE channel = '${core.Query.escapeString(channel.Name)}' GROUP BY command`) as Promise<{ Command: string; Uses: number | bigint; }[]>
	]);
	return addUtilityRows(new Map(rows.map(i => [i.Command, Number(i.Uses)])), utility);
};

/**
 * Aufrufe des utility-bots (chat_data.utility_command_executions, seit 07.11.2026) zaehlen mit - ninou2, 07.11.2026:
 * "commands tab should include all COMMANDS that the [bot] execute, does not matter if its by [the utility-bot]
 * or if it come from the supibot code". Utility-Namen, die bei uns ein Alias sind, laufen unter unserem Namen.
 */
const UTILITY_TABLE = "chat_data.utility_command_executions";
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
		core.Query.raw(`SELECT command AS Command, COUNT(*) AS Uses FROM ${UTILITY_TABLE} GROUP BY command`) as Promise<{ Command: string; Uses: number | bigint; }[]>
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
		uses: uses.get(`custom:${channel.ID}:${i.Name.replace(/^!/, "")}`) ?? 0
	}));
};

const commandOptions = (body: Record<string, unknown>) => ({
	Cooldown: Number(body.cooldown ?? 5) || 0,
	Mod_Only: Boolean(body.mod_only),
	Reply: Boolean(body.reply)
});

/* ---------- notify / banwatch ---------- */

const notifyRows = async (channel: Channel) => (await core.Query.getRecordset<{ Streamer_Login: string; Message: string | null; }[]>(rs => rs
	.select("Streamer_Login", "Message")
	.from("selfbot2_data", "Notify_Live")
	.where("Channel = %n", channel.ID)
	.orderBy("Added ASC")
)).map(i => ({ streamer: i.Streamer_Login, message: i.Message ?? "" }));

const addNotify = async (channel: Channel, streamerLogin: string, message: string) => {
	const streamer = await resolveStreamer(streamerLogin);
	if (!streamer) {
		return false;
	}
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Notify_Live (Channel, Streamer_ID, Streamer_Login, Message)
		VALUES (${channel.ID}, ${escape(streamer.id)}, ${escape(streamer.login)}, ${(message) ? escape(message) : "NULL"})
		ON DUPLICATE KEY UPDATE Streamer_Login = VALUES(Streamer_Login), Message = VALUES(Message)
	`);
	watchStreamer(streamer.id);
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
				await customCommands.edit(existing, str(req.body.response) || existing.Response, commandOptions(req.body));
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
			const names = utilityNamesFor(name).map(i => `'${core.Query.escapeString(i)}'`).join(", ");
			const [own, utility] = await Promise.all([
				core.Query.raw(`
					SELECT u.Name AS Name, COUNT(*) AS Uses
					FROM selfbot2_core.Command_Execution e JOIN selfbot2_core.User_Alias u ON u.ID = e.User_Alias
					WHERE e.Command = '${core.Query.escapeString(name)}'
					GROUP BY e.User_Alias
				`) as Promise<{ Name: string; Uses: number | bigint; }[]>,
				core.Query.raw(`SELECT username AS Name, COUNT(*) AS Uses FROM ${UTILITY_TABLE} WHERE command IN (${names}) GROUP BY username`) as Promise<{ Name: string; Uses: number | bigint; }[]>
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
			const names = utilityNamesFor(name).map(i => `'${core.Query.escapeString(i)}'`).join(", ");
			const [[own], [utility]] = await Promise.all([
				core.Query.raw(`
					SELECT COUNT(*) AS Total, COALESCE(SUM(u.Name = '${login}'), 0) AS Mine
					FROM selfbot2_core.Command_Execution e JOIN selfbot2_core.User_Alias u ON u.ID = e.User_Alias
					WHERE e.Command = '${core.Query.escapeString(name)}'
				`) as Promise<{ Total: number | bigint; Mine: number | bigint | string; }[]>,
				core.Query.raw(`SELECT COUNT(*) AS Total, COALESCE(SUM(username = '${login}'), 0) AS Mine FROM ${UTILITY_TABLE} WHERE command IN (${names})`) as Promise<{ Total: number | bigint; Mine: number | bigint | string; }[]>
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
				: core.Query.raw(`
					SELECT username AS Name, COUNT(*) AS Uses FROM ${UTILITY_TABLE}
					WHERE channel = '${core.Query.escapeString(channel.Name)}' AND command IN (${utilityNamesFor(name).map(i => `'${core.Query.escapeString(i)}'`).join(", ")})
					GROUP BY username
				`) as Promise<{ Name: string; Uses: number | bigint; }[]>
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
			core.Query.raw(`SELECT command AS Command, invocation AS Invocation, COUNT(*) AS Uses FROM ${UTILITY_TABLE} WHERE invocation IS NOT NULL GROUP BY command, invocation`) as Promise<{ Command: string; Invocation: string; Uses: number | bigint; }[]>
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
		const [uses, globalUses] = await Promise.all([usageCounts(channel), globalUsageCounts()]);
		const levels = (await channel.getDataProperty("commandLevels")) ?? {};
		res.json([...sb.Command.data.values()]
			.filter(i => !i.Flags.includes("owner"))
			.map(i => ({
				name: i.Name,
				uses: uses.get(i.Name) ?? 0,
				globalUses: globalUses.get(i.Name) ?? 0,
				aliases: i.Aliases,
				description: i.Description,
				usage: i.Usage,
				noPrefix: i.Flags.includes("no-prefix"),
				permission: i.permission,
				// ninou2, 29.10.2026: Rechte-Stufe je Command, wie "perm <command> everyone|mods|streamer"
				level: effectiveLevel(ownLevel(i), levels[i.Name]),
				disabled: Boolean(commandBlock(channel, i.Name)?.Active),
				external: false
			}))
			// Commands, die nur der utility-bot kann: mit Zahlen, aber ohne Level/An-Aus (die steuert der selfbot nicht)
			.concat(utilityOnlyCommands().map(i => ({
				name: i.Name,
				uses: uses.get(i.Name) ?? 0,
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
		await setBlock(commandBlock(channel, command.Name), disabled, () => Filter.create({ Channel: channel.ID, Command: command.Name, Type: "Blacklist", Response: "None", Issued_By: by }));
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
			res.json(await applyChannelSettings(req, channel));
		}
	}));

	/* ---------- titlenotify ---------- */
	// ninou2, 27.10.2026: "need to add the title notification tab too". Alarme gehoeren je einer Person: neue legt die
	// angemeldete Person fuer sich an, die Channel-Besitzerin kann jeden Alarm in ihrem Channel entfernen.
	const titleNotifyRows = async (channel: Channel) => (await core.Query.raw(`
		SELECT t.Streamer_Login AS streamer, u.Name AS user, t.Added AS added
		FROM selfbot2_data.Title_Notify t JOIN selfbot2_core.User_Alias u ON u.ID = t.User_Alias
		WHERE t.Channel = ${channel.ID}
		ORDER BY t.Streamer_Login, u.Name
	`) as { streamer: string; user: string; added: Date; }[]);

	router.get("/api/titlenotify", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (channel) {
			res.json(await titleNotifyRows(channel));
		}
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
		await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Title_Notify (Channel, Streamer_ID, Streamer_Login, User_Alias)
			VALUES (${channel.ID}, ${escape(streamer.id)}, ${escape(streamer.login)}, ${await issuer(req)})
		`);
		res.json(await titleNotifyRows(channel));
	}));
	router.delete("/api/titlenotify/:streamer/:user", requireSession, route(async (req, res) => {
		const channel = sessionChannel(req, res);
		if (!channel) {
			return;
		}
		const user = await sb.User.get(req.params.user ?? "");
		if (user) {
			await core.Query.raw(`DELETE FROM selfbot2_data.Title_Notify WHERE Channel = ${channel.ID} AND User_Alias = ${user.ID} AND Streamer_Login = ${escape(String(req.params.streamer ?? "").toLowerCase())}`);
		}
		res.json(await titleNotifyRows(channel));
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
		if (!await addNotify(channel, streamer, str(req.body.message).trim())) {
			res.status(404).json({ error: "streamer not found" });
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
		if (!await addNotify(channel, streamer, str(req.body.message).trim())) {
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
		const user = await sb.User.get(String(req.params.username).toLowerCase());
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
			commands: (await customCommands.list(channel)).length,
			notify: (await notifyRows(channel)).length,
			// ninou2, 28.10.2026: Zahl am Title-Notify-Tab stand bis zum Anklicken auf 0
			titlenotify: (await titleNotifyRows(channel)).length,
			banwatch: (await banwatchRows(channel)).length
		});
	}));

	return router;
};
