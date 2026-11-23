import { SupiError } from "supi-core";

import { type Channel, privateMessageChannelSymbol } from "./channel.ts";
import { User } from "./user.ts";
import type { Command } from "./command.ts";
import type { Platform } from "../platforms/template.ts";
import { TWITCH_ANTIPING_CHARACTER } from "../utils/command-utils.ts";

// Wie Supibots classes/filter.ts: sperrt Kombinationen aus User/Channel/Plattform/Command/Aufruf.
// Verwaltet ueber den Command "ban"/"unban" (ersetzt sb-v2s disablecmd, alexmoderat 23.10.2026: "Supibot ban/Filter").

export type Type =
	"Blacklist" | "Whitelist" | "Opt-out" | "Block" | "Unping" | "Unmention" |
	"Cooldown" | "Flags" | "Offline-only" | "Online-only" | "Arguments" | "Reminder-prevention";

type CooldownData = { multiplier: number; override?: undefined; respect?: undefined; }
	| { override: number; respect?: boolean; multiplier?: undefined; };
export type FilterArgumentDescriptor = {
	index?: number | string;
	range?: number[] | string[] | string;
	regex?: string | string[] | RegExp;
	string?: string;
};
export type FilterArgumentDatabaseShape = { args: FilterArgumentDescriptor[]; };
export type ArgumentDescriptor = {
	string?: string;
	regex?: RegExp;
	index?: number;
	range?: [number, number];
};

type ConstructorData = {
	ID: number;
	User_Alias: number | null;
	Channel: number | null;
	Command: string | null;
	Platform: number | null;
	Invocation: string | null;
	Type: Type;
	Response: "None" | "Auto" | "Reason";
	Reason: string | null;
	Blocked_User: number | null;
	Active: boolean;
	Issued_By: number | null;
	Data: string | null;
};
export type CreateData = Partial<Omit<ConstructorData, "ID" | "Active">> & { Issued_By: number; };
type ReasonObject = { string: string; response: Filter["Response"]; reason: Filter["Reason"]; };
type LocalsOptions = {
	channel?: Channel | symbol | null;
	user?: User | null;
	platform?: Platform | null;
	invocation?: string | null;
	command?: Command | string | null;
	skipUserCheck?: boolean;
	includeInactive?: boolean;
};
type ExecuteOptions = Omit<LocalsOptions, "skipUserCheck" | "includeInactive"> & {
	user: User;
	command: Command;
	targetUser?: string | null;
	args: string[];
};
type UnpingOptions = LocalsOptions & { string: string; executor: User | null; };

export type ExecuteResult = { success: true; }
	| { success: false; reason: string; reply: string | null; filter: Filter | { Reason: "Reply"; }; };

const isChannelObject = (input: unknown): input is Channel => Boolean(input && typeof input === "object" && "ID" in input);

export const isCooldownData = (input: Filter["Data"]): input is CooldownData => {
	if (!input || Array.isArray(input)) {
		return false;
	}

	return (typeof input.multiplier === "number" || typeof input.override === "number");
};

export const isArgumentsData = (input: Filter["Data"]): input is ArgumentDescriptor[] => {
	if (!input || !Array.isArray(input)) {
		return false;
	}

	return input.every(i => (
		(typeof i.string === "string" || i.regex instanceof RegExp)
		&& (Array.isArray(i.range) || typeof i.index === "number")
	));
};

export class Filter {
	readonly ID: number;
	readonly User_Alias: number | null;
	readonly Channel: number | null;
	readonly Command: string | null;
	readonly Platform: number | null;
	readonly Invocation: string | null;
	readonly Response: "None" | "Auto" | "Reason";
	readonly Reason: string | null;
	readonly Blocked_User: number | null;
	readonly Issued_By: number | null;
	/** Blacklist sperrt die Kombination, Whitelist erlaubt sie nur dort, Opt-out/Block schuetzen den Ziel-User, ... */
	readonly Type: Type;

	Active: boolean;
	/** Zusatzdaten, nur fuer Cooldown- und Arguments-Filter */
	Data: CooldownData | ArgumentDescriptor[] | null;

	static readonly data = new Map<number, Filter>();
	static readonly types: Record<Type, Set<Filter>> = {
		Arguments: new Set(),
		Blacklist: new Set(),
		Block: new Set(),
		Cooldown: new Set(),
		Flags: new Set(),
		"Offline-only": new Set(),
		"Online-only": new Set(),
		"Opt-out": new Set(),
		"Reminder-prevention": new Set(),
		Unmention: new Set(),
		Whitelist: new Set(),
		Unping: new Set()
	};

	constructor (data: ConstructorData) {
		this.ID = data.ID;
		this.User_Alias = data.User_Alias;
		this.Channel = data.Channel;
		this.Command = data.Command;
		this.Platform = data.Platform;
		this.Invocation = data.Invocation;
		this.Type = data.Type;
		this.Response = data.Response;
		this.Reason = data.Reason;
		this.Blocked_User = data.Blocked_User;
		this.Active = Boolean(data.Active);
		this.Issued_By = data.Issued_By;
		this.Data = this.createFilterData(data.Data);
	}

	/** Arguments: true, wenn ein Argument passt; Cooldown: veraenderte Laenge */
	applyData (data: number | null): number | null;
	applyData (data: string[]): boolean;
	applyData (data: number | null | string[]): number | boolean | null {
		if (this.Type === "Arguments" && Array.isArray(data)) {
			for (const item of this.Data as ArgumentDescriptor[]) {
				const { index, range, regex, string } = item;
				for (let i = 0; i < data.length; i++) {
					const positionCheck = (typeof index === "number")
						? (i === index)
						: Boolean(range && range[0] <= i && i <= range[1]);
					const valueCheck = (typeof string === "string")
						? (data[i] === string)
						: Boolean(regex?.test(data[i]));

					if (positionCheck && valueCheck) {
						return true;
					}
				}
			}

			return false;
		}
		else if (this.Type === "Cooldown" && isCooldownData(this.Data) && (data === null || typeof data === "number")) {
			const value = data ?? 0; // null-Cooldowns zaehlen als 0
			const { multiplier, override, respect } = this.Data;
			if (typeof override === "number") {
				return (respect === false) ? override : Math.min(override, value);
			}
			else if (typeof multiplier === "number") {
				return (data === null) ? data : Math.round(value * multiplier);
			}
		}

		throw new SupiError({
			message: "Invalid combination of input data and filter type",
			args: { filterType: this.Type, inputData: String(data) }
		});
	}

	/* eslint-disable no-bitwise */
	get priority () {
		let priority = 0;
		if (this.Platform) {
			priority |= 0b0000_0001;
		}
		if (this.Channel) {
			priority |= 0b0000_0010;
		}
		if (this.Command) {
			priority |= 0b0000_0100;
		}
		if (this.Invocation) {
			priority |= 0b0000_1000;
		}
		if (this.User_Alias) {
			priority |= 0b0001_0000;
		}

		return priority;
	}
	/* eslint-enable no-bitwise */

	createFilterData (rawData: string | null): ArgumentDescriptor[] | CooldownData | null {
		if (!rawData) {
			return null;
		}

		let data: Record<string, unknown>;
		try {
			data = JSON.parse(rawData) as Record<string, unknown>;
		}
		catch {
			return null;
		}

		if (this.Type === "Arguments") {
			const { args } = data as Partial<FilterArgumentDatabaseShape>;
			if (!args) {
				console.warn("Invalid Args filter - missing args object");
				return null;
			}

			const result: ArgumentDescriptor[] = [];
			for (const arg of args) {
				const obj: ArgumentDescriptor = {};
				if (arg.regex) {
					if (arg.regex instanceof RegExp) {
						obj.regex = arg.regex;
					}
					else if (Array.isArray(arg.regex)) {
						obj.regex = new RegExp(arg.regex[0], arg.regex[1] ?? "");
					}
					else {
						const string = arg.regex.replaceAll(/^\/|\/$/g, "");
						const lastSlashIndex = string.lastIndexOf("/");
						const body = (lastSlashIndex !== -1) ? string.slice(0, lastSlashIndex) : string;
						const flags = (lastSlashIndex !== -1) ? string.slice(lastSlashIndex + 1) : "";
						try {
							obj.regex = new RegExp(body, flags);
						}
						catch (e) {
							console.warn("Invalid string regex representation", e);
							continue;
						}
					}
				}
				else if (arg.string) {
					obj.string = arg.string;
				}
				else {
					console.warn("Invalid filter Args item - type", { arg, filter: this.ID });
					continue;
				}

				if (typeof arg.index === "number") {
					obj.index = arg.index;
				}
				else if (Array.isArray(arg.range)) {
					const [first, second] = [...arg.range].slice(0, 2).map(Number);
					obj.range = [first, second];
				}
				else if (typeof arg.range === "string") {
					const [first, second] = arg.range.split("..").map(Number).slice(0, 2);
					obj.range = [first, second];
				}

				// Infinity ist erlaubt, es steht fuer den offenen Bereich <x, ..>
				if (obj.range && !obj.range.every(i => Number.isInteger(i) || i === Infinity)) {
					console.warn("Invalid numbers provided for filter Args range", { arg, filter: this.ID });
					continue;
				}

				result.push(obj);
			}

			return result;
		}
		else if (this.Type === "Cooldown") {
			const { multiplier, override, respect } = data as { multiplier?: number; override?: number; respect?: boolean; };
			if (typeof multiplier === "number" && typeof override === "undefined") {
				return { multiplier };
			}
			else if (typeof multiplier === "undefined" && typeof override === "number") {
				return { override, respect };
			}

			console.warn("Invalid Cooldown filter - incorrect combination of multiplier/override", { multiplier, override });
		}

		return null;
	}

	async toggle () {
		this.Active = !this.Active;
		const row = await core.Query.getRow("selfbot2_core", "Filter");
		await row.load(this.ID);
		row.values.Active = this.Active;
		await row.save({ skipLoad: true });
	}

	/** Zusatzdaten speichern (JSON in der Form der Datenbank) */
	async saveData (raw: string | null) {
		const row = await core.Query.getRow("selfbot2_core", "Filter");
		await row.load(this.ID);
		row.values.Data = raw;
		await row.save({ skipLoad: true });
		this.Data = this.createFilterData(raw);
	}

	static async initialize () {
		await Filter.loadData();
	}

	static async loadData () {
		const data = await core.Query.getRecordset<ConstructorData[]>(rs => rs
			.select("ID", "User_Alias", "Channel", "Command", "Platform", "Invocation", "Type", "Response", "Reason", "Blocked_User", "Active", "Issued_By", "Data")
			.from("selfbot2_core", "Filter")
		);

		for (const definition of data) {
			const instance = new Filter(definition);
			Filter.data.set(instance.ID, instance);
			Filter.types[instance.Type].add(instance);
		}
	}

	static async reloadData () {
		for (const set of Object.values(Filter.types)) {
			set.clear();
		}

		Filter.data.clear();
		await Filter.loadData();
	}

	static get (identifier: Filter | number) {
		return (identifier instanceof Filter) ? identifier : (Filter.data.get(identifier) ?? null);
	}

	static getLocals (type: Type | "all", options: LocalsOptions) {
		const result: Filter[] = [];
		const set: Iterable<Filter> = (type === "all") ? Filter.data.values() : Filter.types[type];

		const { channel, user, invocation = null, platform, command = null } = options;
		const channelId = (isChannelObject(channel)) ? channel.ID : null;
		const userId = user?.ID ?? null;
		const platformId = platform?.ID ?? null;
		const commandName = (typeof command === "string") ? command : command?.Name ?? null;

		for (const filter of set) {
			if (!options.includeInactive && !filter.Active) {
				continue;
			}
			else if (!options.skipUserCheck && filter.User_Alias !== null && filter.User_Alias !== userId) {
				continue;
			}
			else if (filter.Channel !== null && filter.Channel !== channelId) {
				continue;
			}
			else if (filter.Platform !== null && filter.Platform !== platformId) {
				continue;
			}
			else if (filter.Invocation !== null && filter.Invocation !== invocation) {
				continue;
			}
			else if (filter.Command !== null && filter.Command !== commandName) {
				continue;
			}

			result.push(filter);
		}

		return result;
	}

	/** Prueft alle passenden Filter fuer einen Command-Aufruf; Administratoren sind ausgenommen */
	static async execute (options: ExecuteOptions): Promise<ExecuteResult> {
		const { command, targetUser, user } = options;
		if (await user.getDataProperty("administrator")) {
			return { success: true };
		}

		const channel = options.channel ?? privateMessageChannelSymbol;
		const localFilters = Filter.getLocals("all", { ...options, channel, skipUserCheck: true });

		if (command.Flags.includes("whitelist")) {
			const isWhitelisted = localFilters.some(i => i.Type === "Whitelist" && (i.User_Alias === user.ID || i.User_Alias === null));
			if (!isWhitelisted) {
				return {
					success: false,
					reason: "whitelist",
					filter: { Reason: "Reply" },
					reply: command.Whitelist_Response ?? "You can't use this command as it is whitelisted!"
				};
			}
		}

		const argumentFilter = localFilters.find(i => i.Type === "Arguments" && i.applyData(options.args));
		if (argumentFilter) {
			const targetType = (argumentFilter.Invocation) ? "command invocation" : "command";
			const targetAmount = (argumentFilter.Command) ? "this" : "any";
			return {
				success: false,
				reason: "arguments",
				filter: argumentFilter,
				reply: Filter.getReason({
					reason: argumentFilter.Reason,
					response: argumentFilter.Response,
					string: `You cannot use this argument on this position for ${targetAmount} ${targetType}!`
				})
			};
		}

		const checksTarget = command.Flags.includes("opt-out") || command.Flags.includes("block");
		const userTo = (checksTarget && targetUser) ? await User.get(targetUser) : null;

		if (userTo) {
			const optout = localFilters.find(i => i.Type === "Opt-out" && i.User_Alias === userTo.ID);
			if (optout) {
				const targetType = (optout.Invocation) ? "command invocation" : "command";
				const targetAmount = (optout.Command) ? "this" : "every";
				const string = (user.ID === optout.User_Alias)
					? `🚫 You have opted out from being the target of ${targetAmount} ${targetType}! This includes yourself! 😅`
					: `🚫 That user has opted out from being the target of ${targetAmount} ${targetType}!`;

				return {
					success: false,
					reason: "opt-out",
					filter: optout,
					reply: Filter.getReason({ reason: optout.Reason, response: optout.Response, string })
				};
			}

			const block = localFilters.find(i => (
				i.Type === "Block"
				&& i.User_Alias === userTo.ID
				&& (i.Blocked_User === user.ID || i.Blocked_User === null)
			));
			if (block) {
				const targetType = (block.Invocation) ? "command invocation" : "command";
				const targetAmount = (block.Command) ? "this" : "every";
				return {
					success: false,
					reason: "block",
					filter: block,
					reply: Filter.getReason({
						reason: block.Reason,
						response: block.Response,
						string: `🚫 That user has blocked you from being the target of ${targetAmount} ${targetType}!`
					})
				};
			}
		}

		const blacklist = localFilters.find(i => i.Type === "Blacklist" && (i.User_Alias === user.ID || i.User_Alias === null));
		if (blacklist) {
			let reply: string | null = null;
			if (blacklist.Response === "Reason") {
				reply = blacklist.Reason;
			}
			else if (blacklist.Response === "Auto") {
				reply = Filter.getBlacklistAutoReply(blacklist);
			}

			return { success: false, reason: "blacklist", filter: blacklist, reply };
		}

		const channelLive = (isChannelObject(channel)) ? await channel.isLive() : null;
		const offlineOnly = localFilters.find(i => i.Type === "Offline-only" && (i.User_Alias === user.ID || i.User_Alias === null));
		if (offlineOnly && channelLive === true) {
			const targetType = (offlineOnly.Invocation) ? "command invocation" : "command";
			return {
				success: false,
				reason: "offline-only",
				filter: offlineOnly,
				reply: Filter.getReason({
					reason: offlineOnly.Reason,
					response: offlineOnly.Response,
					string: `🚫 This ${targetType} is only available when the channel is offline!`
				})
			};
		}

		const onlineOnly = localFilters.find(i => i.Type === "Online-only" && (i.User_Alias === user.ID || i.User_Alias === null));
		if (onlineOnly && channelLive === false) {
			const targetType = (onlineOnly.Invocation) ? "command invocation" : "command";
			return {
				success: false,
				reason: "online-only",
				filter: onlineOnly,
				reply: Filter.getReason({
					reason: onlineOnly.Reason,
					response: onlineOnly.Response,
					string: `🚫 This ${targetType} is only available when the channel is online!`
				})
			};
		}

		return { success: true };
	}

	static getBlacklistAutoReply (filter: Pick<Filter, "ID" | "Channel" | "User_Alias" | "Command" | "Invocation">) {
		if (filter.Channel && filter.User_Alias && filter.Command && filter.Invocation) {
			return "You cannot execute this command invocation in this channel.";
		}
		else if (filter.Channel && filter.User_Alias && filter.Command) {
			return "You cannot execute this command in this channel.";
		}
		else if (filter.Channel && filter.Command) {
			return "This command cannot be executed in this channel.";
		}
		else if (filter.Channel && filter.User_Alias) {
			return "You cannot execute any commands in this channel.";
		}
		else if (filter.User_Alias && filter.Command && filter.Invocation) {
			return "You cannot execute this command invocation in any channel.";
		}
		else if (filter.User_Alias && filter.Command) {
			return "You cannot execute this command in any channel.";
		}
		else if (filter.User_Alias) {
			return "You cannot execute any commands in any channel.";
		}
		else if (filter.Command && filter.Invocation) {
			return "This command invocation cannot be executed anywhere.";
		}
		else if (filter.Command) {
			return "This command cannot be executed anywhere.";
		}
		else if (filter.Channel) {
			return "No commands can be executed in this channel.";
		}

		throw new SupiError({ message: "Unrecognized filter configuration", args: { ID: filter.ID } });
	}

	static async create (options: CreateData) {
		const data = {
			Platform: options.Platform ?? null,
			Channel: options.Channel ?? null,
			Command: options.Command ?? null,
			User_Alias: options.User_Alias ?? null,
			Invocation: options.Invocation ?? null,
			Data: options.Data ?? null,
			Type: options.Type ?? "Blacklist",
			Response: options.Response ?? "Auto",
			Reason: options.Reason ?? null,
			Blocked_User: options.Blocked_User ?? null,
			Active: true,
			Issued_By: options.Issued_By
		} as const;

		const row = await core.Query.getRow("selfbot2_core", "Filter");
		row.setValues(data);
		await row.save();

		const filter = new Filter({ ...data, ID: Number(row.values.ID) });
		Filter.data.set(filter.ID, filter);
		Filter.types[filter.Type].add(filter);
		return filter;
	}

	static getMentionStatus (options: LocalsOptions) {
		const filters = Filter.getLocals("Unmention", { ...options, channel: options.channel ?? privateMessageChannelSymbol });
		return (filters.length === 0);
	}

	/**
	 * Unping: Namen der User, die das fuer diesen Command wollen, bekommen ein unsichtbares Zeichen an zweiter Stelle,
	 * damit sie nicht benachrichtigt werden. Nicht vor "." und "@" (Teile von URLs oder Mail-Adressen).
	 */
	static async applyUnping (options: UnpingOptions) {
		const filters = Filter.getLocals("Unping", { ...options, skipUserCheck: true })
			.filter(i => i.Blocked_User === null || options.executor === null || i.Blocked_User === options.executor.ID);

		let { string } = options;
		for (const filter of filters) {
			const user = (filter.User_Alias) ? await User.get(filter.User_Alias) : null;
			if (!user) {
				continue;
			}

			const regex = new RegExp(String.raw`(?<![\/=])\b(${user.Name})(?![.@]\w+)`, "gi");
			string = string.replace(regex, (name: string) => `${name[0]}${TWITCH_ANTIPING_CHARACTER}${name.slice(1)}`);
		}

		return string;
	}

	static getCooldownModifiers (options: LocalsOptions) {
		const filters = Filter.getLocals("Cooldown", options).sort((a, b) => b.priority - a.priority);
		return filters[0] ?? null;
	}

	/** User-IDs, deren Reminder in diesem Channel nicht ausgeloest werden */
	static getReminderPreventions (options: LocalsOptions) {
		return Filter.getLocals("Reminder-prevention", { ...options, skipUserCheck: true }).map(i => i.User_Alias);
	}

	/** Antwort je nach Response-Typ: automatischer Text, eigener Grund oder keine */
	static getReason (options: ReasonObject) {
		const { string, response, reason } = options;
		if (response === "Auto") {
			return string;
		}
		else if (response === "Reason") {
			return reason ?? null;
		}

		return null;
	}
}
