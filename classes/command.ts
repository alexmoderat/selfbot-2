import { SupiDate, SupiError, isGotRequestError } from "supi-core";
import { ZodError } from "zod";

import { getConfig } from "../config.ts";
import { effectiveLevel, isLevelAllowed, type CommandLevel } from "../utils/command-levels.ts";
import { Template } from "./template.ts";
import { Banphrase } from "./banphrase.ts";
import { Filter } from "./filter.ts";
import { type Channel, privateMessageChannelSymbol } from "./channel.ts";
import type { User } from "./user.ts";
import type { Platform } from "../platforms/template.ts";
import type { TwitchMessageData } from "../platforms/twitch-utils.ts";

import CooldownManager from "../utils/cooldown-manager.ts";
import {
	parseParametersFromArguments,
	type ParameterDefinition,
	type ParamFromDefinition
} from "../utils/parameters.ts";
import { checkConfirmation, isMissingRequiredArgument } from "../utils/invocation.ts";
import { MODERATOR_BADGES } from "../utils/text-analysis.ts";
import type { ListedCommand } from "../utils/command-listing.ts";
import { logger } from "../singletons/logger.ts";

const { values: configValues, modules: modulesConfig, responses: configResponses } = getConfig();

type ParameterDefinitions = readonly ParameterDefinition[];

export type Flag =
	| "confirm" // destruktive Argumente (reset/delete/...) brauchen ein abschliessendes "yes" (aus sb-v2)
	| "cooldown-notice" // meldet einmal pro Sperre die Restzeit statt stumm zu bleiben (aus sb-v2)
	| "external-input" // Supibot: Ergebnis enthaelt fremden Text (fuer Pipes, spaeter)
	| "mention" // Antwort beginnt mit "@user, "
	| "mod" // nur Channel-Mods, Broadcaster und Administratoren
	| "no-prefix" // zusaetzlich ueber das Zweit-Prefix "!" aufrufbar (aus sb-v2)
	| "non-nullable" // Supibot: leere Antwort ist ein Fehler (fuer Pipes, spaeter)
	| "block" // Supibot-Filter: Ziel-User (erstes Argument) kann den Aufrufer blocken
	| "opt-out" // Supibot-Filter: Ziel-User (erstes Argument) kann sich austragen
	| "owner" // nur Bot-Administratoren
	| "pipe" // darf in Pipes verwendet werden (spaeter)
	| "skip-banphrase" // Antwort wird nicht gegen Banphrases geprueft
	| "whitelist"; // nur auf ausdrueckliche Freigabe

export type StrictResult = {
	success?: boolean;
	reply?: string | null;
	cooldown?: number | null;
	replyWithPrivateMessage?: boolean;
	/** Als Twitch-Reply auf die ausloesende Nachricht senden statt normal (sb-v2: result.replyTo) */
	replyTo?: boolean;
};
export type Result = StrictResult & {
	reason?: string;
};

export type ContextPlatformSpecificData = TwitchMessageData | null;

export type ResultFailure = { success: false; reply: string; };
export const isResultFailure = (input: unknown): input is ResultFailure => (
	input !== null
	&& typeof input === "object"
	&& ("success" in input) && input.success === false
	&& ("reply" in input) && typeof input.reply === "string"
);

type ContextData<T extends ParameterDefinitions> = {
	user: User;
	platform: Platform;
	invocation: string;
	channel: Channel | null;
	privateMessage: boolean;
	platformSpecificData: ContextPlatformSpecificData;
	params: ParamFromDefinition<T>;
	usedPrefix: string;
};

export type Permissions = {
	administrator: boolean;
	channelOwner: boolean;
	moderator: boolean;
};

export class Context<T extends ParameterDefinitions = ParameterDefinitions> {
	readonly command: Command;
	readonly invocation: string;
	readonly user: User;
	readonly platform: Platform;
	readonly channel: Channel | null;
	readonly privateMessage: boolean;
	readonly platformSpecificData: ContextPlatformSpecificData;
	readonly params: ParamFromDefinition<T>;
	/** Ueber welches Prefix aufgerufen wurde ("? ", "!", ...) - fuer Hinweise wie "To confirm, run: ..." */
	readonly usedPrefix: string;

	constructor (command: Command, data: ContextData<T>) {
		this.command = command;
		this.invocation = data.invocation;
		this.user = data.user;
		this.platform = data.platform;
		this.channel = data.channel;
		this.privateMessage = data.privateMessage;
		this.platformSpecificData = data.platformSpecificData;
		this.params = data.params;
		this.usedPrefix = data.usedPrefix;
	}

	/** Anzeigename wie in sb-v2 ("@AlexModerat, ..."), sonst der Login-Name */
	get displayName () {
		return this.platformSpecificData?.displayName ?? this.user.Name;
	}

	get isBroadcaster () {
		return Boolean(this.platformSpecificData?.badges.some(i => i.set_id === "broadcaster"));
	}

	async getUserPermissions (): Promise<Permissions> {
		const administrator = (await this.user.getDataProperty("administrator")) === true;
		const channelOwner = (this.channel) ? this.platform.isUserChannelOwner(this.channel, this.user) : false;
		const badges = this.platformSpecificData?.badges ?? [];
		// "lead_moderator" ist ein eigenes Badge-Set (vom Broadcaster befoerderte Mods), zaehlt aber als Mod -
		// sb-v2, 22.09.2026: alexmoderat traegt in #testaccountalexmoderat nur dieses Badge
		const moderator = badges.some(i => MODERATOR_BADGES.has(i.set_id) || i.set_id === "broadcaster");

		return { administrator, channelOwner, moderator };
	}

	/**
	 * Wie Supibots Context.getBestAvailableEmote: erstes verfuegbares Emote, sonst der Fallback.
	 * Emote-Verfuegbarkeit (eigene Twitch-Emotes, 7TV/BTTV/FFZ des Channels) kommt in Block 7;
	 * bis dahin immer der Fallback.
	 */
	getBestAvailableEmote (_emotes: readonly string[], fallback: string): Promise<string> {
		return Promise.resolve(fallback);
	}

	async sendIntermediateMessage (message: string) {
		if (this.channel) {
			await this.channel.send(message);
		}
		else {
			await this.platform.pm(message, this.user);
		}
	}

	get messageLimit () {
		return this.platform.Message_Limit;
	}
}

export type CommandDefinition<T extends ParameterDefinitions = ParameterDefinitions> = {
	Name: string;
	Aliases: string[] | null;
	Description: string | null;
	/** Kurzform wie in sb-v2 ("roll [min max | NdM]"); <...> = Pflicht, fehlt es, kommt die Usage als Antwort */
	Usage: string | null;
	Cooldown: number;
	Flags: Flag[];
	Params: T;
	Whitelist_Response: string | null;
	Code: (this: Command, context: Context<T>, ...args: string[]) => StrictResult | Promise<StrictResult>;
	Dynamic_Description: ((this: Command, prefix: string) => string[] | Promise<string[]>) | null;
	initialize?: (this: Command) => void | Promise<void>;
	destroy?: (this: Command) => void;
};

/** Wie Supibots declare(): Typinferenz fuer Params, sonst nur Durchreichen */
export function declare<const T extends ParameterDefinitions> (definition: CommandDefinition<T>): CommandDefinition<T> {
	return definition;
}

type ExecuteOptions = {
	/** Fertiges Command-Objekt statt Suche ueber den Namen (Custom Commands) */
	command?: Command;
	privateMessage?: boolean;
	skipPending?: boolean;
	usedPrefix?: string;
};

/** Geparste Parameter zurueck in "name:wert" - fuer den Bestaetigungshinweis, sonst fiele z. B. channel:ninou2 weg */
export const formatParams = (params: Record<string, unknown>) => Object.entries(params)
	.filter(([, value]) => value !== undefined && value !== null)
	.map(([key, value]) => {
		const text = (value instanceof Date) ? value.toISOString() : String(value);
		return `${key}:${(/\s/.test(text)) ? `"${text}"` : text}`;
	});

export class Command extends Template {
	readonly Name: string;
	readonly Aliases: string[];
	readonly Description: string | null;
	readonly Usage: string | null;
	readonly Cooldown: number;
	readonly Flags: readonly Flag[];
	readonly Params: ParameterDefinitions;
	readonly Whitelist_Response: string | null;
	readonly Code: CommandDefinition["Code"];
	readonly Dynamic_Description: CommandDefinition["Dynamic_Description"];
	readonly data: Record<string, unknown> = {};

	#ready = false;
	readonly #customDestroy: (() => void) | null;

	static readonly data = new Map<string, Command>();
	static readonly #cooldownManager = new CooldownManager(configValues.pendingCommandTimeout);
	// Je Sperre nur einmal "slow down" melden (sb-v2: cooldownGemeldet)
	static readonly #cooldownNotified = new Map<string, number>();

	constructor (definition: CommandDefinition) {
		super();
		this.Name = definition.Name;
		this.Aliases = definition.Aliases ?? [];
		this.Description = definition.Description;
		this.Usage = definition.Usage;
		this.Cooldown = definition.Cooldown;
		this.Flags = Object.freeze([...definition.Flags]);
		this.Params = definition.Params;
		this.Whitelist_Response = definition.Whitelist_Response;
		this.Code = definition.Code;
		this.Dynamic_Description = definition.Dynamic_Description;
		this.#customDestroy = definition.destroy?.bind(this) ?? null;

		if (definition.initialize) {
			Promise.resolve(definition.initialize.call(this))
				.then(() => { this.#ready = true; })
				.catch((e: unknown) => console.warn("Command-Initialisierung fehlgeschlagen", { command: this.Name, error: e }));
		}
		else {
			this.#ready = true;
		}
	}

	get ready () {
		return this.#ready;
	}

	async execute (context: Context, ...args: string[]): Promise<StrictResult> {
		if (!this.#ready) {
			return { success: false, reply: null };
		}

		return await this.Code(context, ...args);
	}

	async getDynamicDescription () {
		return (this.Dynamic_Description) ? await this.Dynamic_Description(Command.prefix) : null;
	}

	getDetailURL () {
		const base = configValues.commandDetailUrlPrefix;
		return (base) ? `${base}/${encodeURIComponent(this.Name)}` : null;
	}

	/** Rechte-Stufe wie in sb-v2s Permission-Feld */
	get permission (): ListedCommand["permission"] {
		if (this.Flags.includes("owner")) {
			return "owner";
		}

		return (this.Flags.includes("mod")) ? "mod" : "everyone";
	}

	toListed (): ListedCommand {
		return {
			Name: this.Name,
			Aliases: this.Aliases,
			Description: this.Description,
			Usage: this.Usage,
			permission: this.permission,
			noPrefix: this.Flags.includes("no-prefix")
		};
	}

	getCacheKey () {
		return `selfbot-command-${this.Name}`;
	}

	destroy () {
		this.#customDestroy?.();
	}

	static get prefix () {
		return modulesConfig.commands.prefix;
	}

	static async getPrefix (channel: Channel | null): Promise<string> {
		const custom = (channel) ? await channel.getDataProperty("prefix") : null;
		return custom ?? Command.prefix;
	}

	static loadData () {
		return Promise.resolve();
	}

	static importData (definitions: readonly CommandDefinition[]) {
		for (const old of Command.data.values()) {
			old.destroy();
		}

		Command.data.clear();
		for (const definition of definitions) {
			Command.data.set(definition.Name, new Command(definition as CommandDefinition));
		}

		Command.validate();
	}

	static validate () {
		if (Command.data.size === 0) {
			console.warn("Keine Commands geladen - der Bot reagiert auf keine Commands");
		}

		const names: string[] = [];
		for (const command of Command.data.values()) {
			names.push(command.Name, ...command.Aliases);
		}

		const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
		if (duplicates.length > 0) {
			throw new SupiError({ message: "Duplicate command names or aliases", args: { duplicates: duplicates.join(",") } });
		}
	}

	static get (identifier: Command | string): Command | null {
		if (identifier instanceof Command) {
			return identifier;
		}

		const direct = Command.data.get(identifier);
		if (direct) {
			return direct;
		}

		for (const command of Command.data.values()) {
			if (command.Aliases.includes(identifier)) {
				return command;
			}
		}

		return null;
	}

	static is (string: string) {
		return string.startsWith(Command.prefix) && Command.get(string.slice(Command.prefix.length).split(" ")[0]) !== null;
	}

	static async checkAndExecute (data: {
		command: string;
		args: string[];
		user: User;
		channel: Channel | null;
		platform: Platform;
		platformSpecificData: ContextPlatformSpecificData;
		options?: ExecuteOptions;
	}): Promise<Result> {
		const { command: identifier, user, channel, platform, platformSpecificData } = data;
		const options = data.options ?? {};

		if (channel && !channel.writable) {
			return { success: false, reason: `channel-${channel.Mode.toLowerCase()}` };
		}

		const command = options.command ?? Command.get(identifier);
		if (!command) {
			return { success: false, reason: "no-command" };
		}

		const channelKey: number | symbol = channel?.ID ?? privateMessageChannelSymbol;
		const displayName = platformSpecificData?.displayName ?? user.Name;
		// ninou2, 17.10.2026: der Broadcaster ist in seinem eigenen Chat nie vom Cooldown betroffen (aus sb-v2)
		const isBroadcaster = Boolean(platformSpecificData?.badges.some(i => i.set_id === "broadcaster"));
		const skipCooldown = platform.debug || isBroadcaster;
		if (!skipCooldown && !Command.#cooldownManager.check(channelKey, user.ID, command.Name, Boolean(options.skipPending))) {
			const pending = Command.#cooldownManager.fetchPending(user.ID);
			if (!pending && command.Flags.includes("cooldown-notice")) {
				const remaining = Command.#cooldownManager.remaining(channelKey, user.ID, command.Name);
				const key = `${String(channel?.ID ?? "pm")}:${user.ID}:${command.Name}`;
				if (remaining && Command.#cooldownNotified.get(key) !== remaining.until) {
					Command.#cooldownNotified.set(key, remaining.until);
					return { success: false, reason: "cooldown", reply: `@${displayName}, slow down — ${remaining.seconds}s left.` };
				}
			}

			return {
				success: false,
				reason: (pending) ? "pending" : "cooldown",
				reply: (pending && options.privateMessage) ? pending.description : null
			};
		}

		if (!skipCooldown && !options.skipPending) {
			Command.#cooldownManager.setPending(
				user.ID,
				`You have a pending command: "${identifier}" used in "${channel?.Name ?? "PMs"}" at ${new SupiDate().sqlDateTime()}`
			);
		}

		// Wie Supibot: Cooldown-Filter (ban type:cooldown multiplier:x) veraendern die Laenge
		const finish = (cooldown: number | null) => {
			Command.#cooldownManager.unsetPending(user.ID);
			if (skipCooldown || cooldown === null) {
				return;
			}

			const cooldownFilter = Filter.getCooldownModifiers({ platform, channel, command, invocation: identifier, user });
			const length = (cooldownFilter) ? cooldownFilter.applyData(cooldown) : cooldown;
			if (length !== null) {
				Command.#cooldownManager.set(channelKey, user.ID, command.Name, length);
			}
		};

		const usedPrefix = options.usedPrefix ?? Command.prefix;
		let args = data.args.filter(Boolean);
		let params = {} as ParamFromDefinition<ParameterDefinitions>;
		let failedParams: string | null = null;
		if (command.Params.length > 0) {
			const parsed = parseParametersFromArguments(command.Params, args);
			// Wie Supibot: nicht sofort abbrechen, erst die Filter pruefen
			if (!parsed.success) {
				failedParams = parsed.reply;
			}
			else {
				args = parsed.args;
				params = parsed.parameters as ParamFromDefinition<ParameterDefinitions>;
			}
		}

		const filterData = await Filter.execute({
			user,
			command,
			invocation: identifier,
			channel,
			platform,
			targetUser: args[0] ?? null,
			args
		});
		if (!filterData.success) {
			finish(command.Cooldown);
			return { success: false, reason: `filter-${filterData.reason}`, reply: filterData.reply };
		}
		else if (failedParams !== null) {
			finish(command.Cooldown);
			return { success: false, reason: "params", reply: failedParams };
		}

		// Loeschen/Zuruecksetzen nur mit "yes" am Ende (ninou2, 06.10.2026, aus sb-v2)
		const confirmation = (command.Flags.includes("confirm")) ? checkConfirmation(args) : null;
		if (confirmation) {
			args = confirmation.args;
		}

		const context = new Context(command, {
			user,
			platform,
			invocation: identifier,
			channel,
			privateMessage: Boolean(options.privateMessage),
			platformSpecificData,
			params,
			usedPrefix
		});

		const permissionCheck = await Command.checkPermissions(command, context);
		if (!permissionCheck.success) {
			finish(command.Cooldown);
			return permissionCheck;
		}

		const missingRequired = isMissingRequiredArgument(command.Usage, args);
		if (missingRequired) {
			finish(command.Cooldown);
			const usage = (command.Usage as string).startsWith("!") ? command.Usage : `${usedPrefix}${command.Usage}`;
			const description = (command.Description) ? ` — ${command.Description}` : "";
			return { success: false, reason: "usage", reply: `@${displayName}, Usage: ${usage}${description}` };
		}
		else if (confirmation?.destructive && !confirmation.confirmed) {
			finish(command.Cooldown);
			return {
				success: false,
				reason: "confirm",
				reply: `@${displayName}, this deletes or resets data. To confirm, run: ${usedPrefix}${[identifier, ...args, "yes", ...formatParams(params)].join(" ")}`
			};
		}

		const logBase = {
			User_Alias: user.ID,
			Command: command.Name,
			Platform: platform.ID,
			Channel: channel?.ID ?? null,
			Invocation: identifier,
			Arguments: JSON.stringify(args)
		};

		let execution: Result;
		try {
			const start = process.hrtime.bigint();
			const result = await command.execute(context, ...args);
			const end = process.hrtime.bigint();

			logger.logCommandExecution({
				...logBase,
				Executed: new SupiDate(),
				Success: (result.success !== false),
				Result: result.reply?.trim().slice(0, 300) ?? null,
				Execution_Time: core.Utils.round(Number(end - start) / 1_000_000, 3)
			});

			execution = result;
		}
		catch (e) {
			const error = (e instanceof Error) ? e : new Error(String(e));
			const isExternal = isGotRequestError(error);
			const errorID = await logger.logError("Command", error, {
				origin: (isExternal) ? "External" : "Internal",
				context: { command: command.Name, invocation: identifier, user: user.Name, channel: channel?.Name ?? null },
				arguments: args
			});

			logger.logCommandExecution({
				...logBase,
				Executed: new SupiDate(),
				Success: false,
				Result: error.message.slice(0, 300),
				Execution_Time: null
			});

			const idString = (errorID !== null) ? ` (ID ${errorID})` : "";
			if (isExternal) {
				execution = { success: false, reason: "got-error", reply: `Third party service failed! 🚨${idString}` };
			}
			else if (error instanceof ZodError) {
				execution = { success: false, reason: "zod-error", reply: `Schema validation failed! 🚨${idString}` };
			}
			else {
				execution = { success: false, reason: "error", reply: `${configResponses.commandErrorResponse}${idString}` };
			}
		}

		finish(execution.cooldown === undefined ? command.Cooldown : execution.cooldown);

		// Wie Supibot: Links ersetzen, wo sie nicht erlaubt sind, danach Supibots Ausgabe-Filter (Banphrase)
		if (execution.reply && channel) {
			if (!channel.Links_Allowed) {
				execution.reply = core.Utils.replaceLinks(execution.reply, "[LINK]");
			}

			if (!command.Flags.includes("skip-banphrase")) {
				const banphraseResult = await Banphrase.execute(execution.reply, channel);
				execution.reply = banphraseResult.string;
				if (!banphraseResult.passed) {
					execution.success = false;
					execution.reason = "banphrase";
				}
			}
		}

		if (execution.reply && command.Flags.includes("mention") && channel) {
			execution.reply = `@${displayName}, ${execution.reply}`;
		}

		return execution;
	}

	static async checkPermissions (command: Command, context: Context): Promise<Result> {
		if (command.Flags.includes("owner")) {
			const permissions = await context.getUserPermissions();
			return (permissions.administrator) ? { success: true } : { success: false, reason: "permission", reply: null };
		}

		// Channel kann den Command strenger stellen (!permissions, Dashboard)
		const own: CommandLevel = (command.Flags.includes("mod")) ? "mod" : "everyone";
		const overrides = (context.channel) ? await context.channel.getDataProperty("commandLevels") : null;
		const level = effectiveLevel(own, overrides?.[command.Name]);
		if (level === "everyone") {
			return { success: true };
		}

		return (isLevelAllowed(await context.getUserPermissions(), level))
			? { success: true }
			: { success: false, reason: "permission", reply: null };
	}
}
