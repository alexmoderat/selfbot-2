import { SupiError } from "supi-core";
import type { PlatformConfig } from "../config.ts";
import type { Channel } from "../classes/channel.ts";
import type { User } from "../classes/user.ts";
import type { ContextPlatformSpecificData } from "../classes/command.ts";

export type CommandRequest = {
	user: User;
	channel: Channel | null;
	message: string;
	platformSpecificData: ContextPlatformSpecificData;
	/** Antwortet per Reply auf diese Nachricht (Twitch: reply_parent_message_id) */
	replyTo?: string | null;
};

// Wie Supibots platforms/template.ts, auf das Noetige fuer Twitch, Kick und Net reduziert.
export abstract class Platform<T extends PlatformConfig = PlatformConfig> {
	readonly ID: number;
	readonly name: T["type"];
	readonly selfName: string;
	readonly selfId: string;
	readonly Message_Limit: number;
	readonly config: T["platform"];

	static readonly list: Platform[] = [];

	protected constructor (config: T) {
		this.ID = config.ID;
		this.name = config.type;
		this.selfName = config.selfName.toLowerCase();
		this.selfId = config.selfId;
		this.Message_Limit = config.messageLimit;
		this.config = config.platform;
	}

	abstract connect (): Promise<void>;
	abstract send (message: string, channel: Channel, options?: { replyTo?: string | null; }): Promise<void>;
	abstract pm (message: string, user: User): Promise<void>;
	abstract isUserChannelOwner (channel: Channel, user: User): boolean;

	/** Live-Status eines Channels; null = unbekannt (Plattform ohne Streams) */
	isChannelLive (_channel: Channel): Promise<boolean | null> {
		return Promise.resolve(null);
	}

	/** Plattformen mit eingeschraenktem Command-Umfang (Kick: viele Commands sprechen nur Twitch) */
	isCommandAllowed (_commandName: string) {
		return true;
	}

	/** Debug-Plattformen (Net) haben keine Cooldowns */
	get debug () {
		return false;
	}

	get capital () {
		return this.name.charAt(0).toUpperCase() + this.name.slice(1);
	}

	/**
	 * Gemeinsamer Ablauf fuer eingehende Nachrichten: Prefix erkennen, Command ausfuehren,
	 * Antwort kuerzen und zurueckschicken. Gibt zurueck, ob ein Command erkannt wurde.
	 */
	async handleCommand (request: CommandRequest): Promise<boolean> {
		const { Command } = await import("../classes/command.ts");
		const { ALT_PREFIX, isAltPrefixFullCommand, isAltPrefixOwnedElsewhere, parseInvocation } = await import("../utils/invocation.ts");

		const prefix = await Command.getPrefix(request.channel);
		const isNoPrefix = (invocation: string) => Boolean(Command.get(invocation)?.Flags.includes("no-prefix"));
		let parsed = parseInvocation(request.message, prefix, isNoPrefix);
		// Eigener Channel-Prefix (z. B. "!" in ninou2): "sb ..." geht dort zusaetzlich weiter
		if (!parsed && prefix !== Command.prefix) {
			parsed = parseInvocation(request.message, Command.prefix, isNoPrefix);
		}
		if (!parsed) {
			return false;
		}

		// Zweit-Prefix "!" in diesem Channel aus (neue Channels, ninou2, 24.11.2026); ein eigener Channel-Prefix "!" bleibt gueltig
		if (request.channel && parsed.usedPrefix === ALT_PREFIX && prefix !== ALT_PREFIX && (await request.channel.getDataProperty("altPrefixDisabled")) === true) {
			return false;
		}

		// Kein eingebautes Command (oder "!wort" ohne no-prefix-Command)? Dann die Custom Commands des Channels
		let custom = null;
		if (request.channel && (parsed.altOnly || !Command.get(parsed.invocation))) {
			custom = await sb.modules.customCommands.resolve(request.channel, parsed.invocation).catch(() => null);
		}
		// utility-Channels: Commands des utility-bots beantwortet nur er, alle anderen "!"-Aufrufe der selfbot wie "sb ..."
		if (request.channel) {
			const { getConfig } = await import("../config.ts");
			const { getUtilityInvocations } = await import("../utils/command-listing.ts");
			const { utilityChannels, utilityCommands, otherBotCommandsDir } = getConfig().values;
			const utilityKnows = (invocation: string) => getUtilityInvocations(otherBotCommandsDir, utilityCommands).has(invocation);
			if (isAltPrefixOwnedElsewhere(parsed, request.channel.Name, utilityChannels, utilityKnows)) {
				return false;
			}
			if (!custom && Command.get(parsed.invocation) && isAltPrefixFullCommand(parsed, request.channel.Name, utilityChannels)) {
				parsed.altOnly = false;
			}
		}
		if (parsed.altOnly && !custom) {
			return false;
		}
		const builtIn = (custom) ? null : Command.get(parsed.invocation);
		if (builtIn && !this.isCommandAllowed(builtIn.Name)) {
			return false;
		}

		const result = await Command.checkAndExecute({
			command: parsed.invocation,
			args: parsed.args,
			user: request.user,
			channel: request.channel,
			platform: this,
			platformSpecificData: request.platformSpecificData,
			options: { privateMessage: !request.channel, usedPrefix: parsed.usedPrefix, command: custom ?? undefined }
		});

		if (!result.reply) {
			return (result.reason !== "no-command");
		}

		// Ausloesender Befehl am Ende, nur fuer ninou2 (utils/trigger-suffix.ts)
		const { withTrigger } = await import("../utils/trigger-suffix.ts");
		const reply = withTrigger(Platform.trimMessage(result.reply, this.Message_Limit), {
			invocation: parsed.invocation,
			usedPrefix: parsed.usedPrefix,
			userId: request.user.ID,
			commandName: builtIn?.Name ?? null
		}, this.Message_Limit);
		if (request.channel) {
			// Wie sb-v2: normal senden, als Reply nur wenn der Command es verlangt
			const replyTo = (result.replyTo) ? request.replyTo ?? null : null;
			await this.send(reply, request.channel, { replyTo });
		}
		else {
			await this.pm(reply, request.user);
		}

		return true;
	}

	static trimMessage (message: string, limit: number) {
		const clean = message.replace(/\s+/g, " ").trim();
		return (clean.length > limit) ? `${clean.slice(0, limit - 1)}…` : clean;
	}

	static async create (config: PlatformConfig): Promise<Platform> {
		let platform: Platform;
		if (config.type === "twitch") {
			const { TwitchPlatform } = await import("./twitch.ts");
			platform = new TwitchPlatform(config);
		}
		else {
			const { NetPlatform } = await import("./net.ts");
			platform = new NetPlatform(config);
		}

		Platform.list.push(platform);
		return platform;
	}

	static get (identifier: number | string): Platform | null {
		return Platform.list.find(i => i.ID === identifier || i.name === identifier) ?? null;
	}

	static getAsserted (identifier: number | string): Platform {
		const platform = Platform.get(identifier);
		if (!platform) {
			throw new SupiError({ message: "Assert error: platform not found", args: { identifier } });
		}

		return platform;
	}
}
