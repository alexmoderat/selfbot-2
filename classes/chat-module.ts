import { SupiError } from "supi-core";
import type { Channel } from "./channel.ts";
import type { User } from "./user.ts";
import type { Platform } from "../platforms/template.ts";
import type { TwitchMessageData } from "../platforms/twitch-utils.ts";
import type { PubSubEventName } from "../singletons/pubsub.ts";

// Wie Supibots classes/chat-module.ts: Module reagieren auf Plattform-Events.
// scope "global" = ueberall aktiv, scope "channel" = nur in Channels mit Eintrag in Channel_Chat_Module.

type EventBase = {
	platform: Platform;
	channel: Channel;
};
export type ChatModuleEventMap = {
	message: EventBase & {
		user: User;
		message: string;
		messageId: string;
		data: TwitchMessageData;
		isCommand: boolean;
	};
	online: EventBase;
	offline: EventBase;
	/** Sub/Resub/Subgift/Raid (EventSub channel.chat.notification), Mod-Jubilaeum/Meilensteine (CatQuery-Firehose) */
	usernotice: EventBase & UsernoticeData;
	/** Neuer Login in der Chatterliste (Join-Poller, Ersatz fuer IRC-JOIN) */
	userJoin: EventBase & { userName: string; };
	/** Neuer Follower (EventSub channel.follow) - nur in Channels, die es brauchen (Follow-Schutz) */
	follow: EventBase & { userId: string; userName: string; userDisplayName: string; };
	/** Zustand des Channels: gesperrt (Abo widerrufen), Bot gebannt, Feature-Sperre (sb-v2: NOTICE msg-ids) */
	channelState: EventBase & { msgId: string; text: string; };
} & {
	// Rohe Hermes/PubSub-Nachrichten ("raw" fuer alle) und benannte Arten (modAction, automodQueue, ...)
	[E in "raw" | PubSubEventName]: PubSubEvent;
};
export type PubSubEvent = {
	platform: Platform;
	/** null bei Themen ohne Channel (chatrooms-user-v1) oder Channels, die der Bot nicht kennt */
	channel: Channel | null;
	topic: string;
	broadcasterId: string;
	payload: unknown;
};
export type ChatModuleEventName = keyof ChatModuleEventMap;
type ChannelEventName = "message" | "online" | "offline" | "usernotice" | "userJoin" | "follow" | "channelState";

/** Usernotice im Format von sb-v2 (IRC-msg-id + Tags), damit portierte Module unveraendert lesen */
export type UsernoticeData = {
	/** sub, resub, subgift, raid, modiversary, viewermilestone */
	msgId: string;
	userId: string;
	userName: string;
	tags: Record<string, unknown>;
	text: string;
};

export type ChatModuleRuntime = {
	/** Specific_Arguments aus Channel_Chat_Module (JSON), bei globalen Modulen null */
	args: unknown;
};

type Handlers = {
	[E in ChatModuleEventName]?: (context: ChatModuleEventMap[E], runtime: ChatModuleRuntime) => void | Promise<void>;
};

export type ChatModuleDefinition = {
	name: string;
	description: string | null;
	scope: "global" | "channel";
	initialize?: () => void | Promise<void>;
	destroy?: () => void;
	handlers: Handlers;
};

export function defineChatModule (definition: ChatModuleDefinition): ChatModuleDefinition {
	return definition;
}

type AttachmentRow = {
	Channel: number;
	Chat_Module: string;
	Specific_Arguments: string | null;
};

export class ChatModuleManager {
	readonly #definitions = new Map<string, ChatModuleDefinition>();
	readonly #channelAttachments = new Map<number, Map<string, ChatModuleRuntime>>();
	#initialized = false;

	constructor (definitions: readonly ChatModuleDefinition[]) {
		for (const definition of definitions) {
			if (this.#definitions.has(definition.name)) {
				throw new SupiError({ message: "Duplicate chat module name", args: { name: definition.name } });
			}

			this.#definitions.set(definition.name, definition);
		}
	}

	async initialize () {
		if (this.#initialized) {
			throw new SupiError({ message: "Chat module manager already initialized" });
		}

		this.#initialized = true;
		if (this.#definitions.size === 0) {
			console.warn("Keine Chat-Module konfiguriert");
			return;
		}

		await this.reloadAttachments();
		for (const definition of this.#definitions.values()) {
			await definition.initialize?.();
		}
	}

	async reloadAttachments () {
		this.#channelAttachments.clear();

		const names = [...this.#definitions.values()].filter(i => i.scope === "channel").map(i => i.name);
		if (names.length === 0) {
			return;
		}

		const rows = await core.Query.getRecordset<AttachmentRow[]>(rs => rs
			.select("Channel", "Chat_Module", "Specific_Arguments")
			.from("selfbot_core", "Channel_Chat_Module")
			.where("Chat_Module IN %s+", names)
		);

		for (const row of rows) {
			let map = this.#channelAttachments.get(row.Channel);
			if (!map) {
				map = new Map();
				this.#channelAttachments.set(row.Channel, map);
			}

			map.set(row.Chat_Module, {
				args: (row.Specific_Arguments) ? JSON.parse(row.Specific_Arguments) as unknown : null
			});
		}
	}

	get names () {
		return [...this.#definitions.keys()];
	}

	isAttached (name: string, channel: Channel) {
		const definition = this.#definitions.get(name);
		if (!definition) {
			return false;
		}

		return (definition.scope === "global") || Boolean(this.#channelAttachments.get(channel.ID)?.has(name));
	}

	/** Chat-Events haben immer einen Channel */
	dispatch<E extends ChannelEventName> (event: E, context: ChatModuleEventMap[E]) {
		this.#dispatch(event, context, context.channel);
	}

	/** PubSub-Events: ohne Channel nur an globale Module */
	dispatchPubSub (event: "raw" | PubSubEventName, context: PubSubEvent) {
		this.#dispatch(event, context, context.channel);
	}

	/** Verteilt ein Event an alle passenden Module; Fehler eines Moduls stoppen die anderen nicht */
	#dispatch<E extends ChatModuleEventName> (event: E, context: ChatModuleEventMap[E], channel: Channel | null) {
		for (const definition of this.#definitions.values()) {
			const handler = definition.handlers[event];
			if (!handler) {
				continue;
			}

			let runtime: ChatModuleRuntime | undefined;
			if (definition.scope === "global") {
				runtime = { args: null };
			}
			else if (channel) {
				runtime = this.#channelAttachments.get(channel.ID)?.get(definition.name);
			}

			if (!runtime) {
				continue;
			}

			const run = async () => await handler(context, runtime);
			run().catch((e: unknown) => {
				console.warn("Chat-Modul-Fehler", { module: definition.name, event, channel: channel?.Name ?? null, error: e });
			});
		}
	}

	destroy () {
		for (const definition of this.#definitions.values()) {
			definition.destroy?.();
		}
	}
}
