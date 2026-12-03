import crypto from "node:crypto";
import WebSocket from "ws";

import { getUserToken, invalidateUserToken } from "../platforms/twitch-utils.ts";
import { ModEvents } from "./eventsub-mod.ts";
import { REPLACED_TOPIC_PREFIXES } from "../utils/eventsub-mod.ts";
import type { Channel } from "../classes/channel.ts";
import type { Platform } from "../platforms/template.ts";

/**
 * Twitch PubSub wie in scriptorex (client/twitch-pubsub.js): eine WebSocket-Verbindung zu wss://pubsub-edge.twitch.tv,
 * LISTEN mit Nonce und User-Token, PING alle 250 s, bei RECONNECT neu aufbauen. Unterschiede zu scriptorex: mehrere
 * Verbindungen (Twitch erlaubt 50 Topics je Verbindung), Neuaufbau mit Backoff statt reconnecting-websocket und die
 * Nachrichten gehen als benannte Chat-Modul-Events an sb.ChatModule ("raw" fuer alles, dazu z. B. "modAction").
 */
const URL_PUBSUB = "wss://pubsub-edge.twitch.tv";
const MAX_TOPICS_PER_CONNECTION = 50;
const PING_INTERVAL = 250_000;
const PONG_TIMEOUT = 10_000;
const RECONNECT_MIN = 1000;
const RECONNECT_MAX = 60_000;
const LISTEN_BATCH_DELAY = 200;
const LOG_RAW = process.env.PUBSUB_LOG_RAW === "1";

export const PUBSUB_EVENTS = {
	chat_moderator_actions: "modAction",
	"automod-queue": "automodQueue",
	"low-trust-users": "lowTrust",
	"video-playback-by-id": "videoPlayback",
	"hype-train-events-v1": "hypeTrain",
	"predictions-channel-v1": "predictions",
	"community-points-channel-v1": "channelPoints",
	raid: "raid",
	"shield-mode": "shieldMode",
	"channel-unban-requests": "unbanRequest",
	"broadcast-settings-update": "broadcastSettings",
	"chatrooms-user-v1": "chatroomsUser"
} as const;
export type PubSubEventName = typeof PUBSUB_EVENTS[keyof typeof PUBSUB_EVENTS];

/** Topic-Satz eines Channels; uid = eigene User-ID fuer moderator-gebundene Topics */
export const channelTopics = (uid: string, broadcasterId: string) => [
	`chat_moderator_actions.${uid}.${broadcasterId}`,
	`automod-queue.${uid}.${broadcasterId}`,
	`low-trust-users.${uid}.${broadcasterId}`,
	`shield-mode.${uid}.${broadcasterId}`,
	`channel-unban-requests.${uid}.${broadcasterId}`,
	`video-playback-by-id.${broadcasterId}`,
	`hype-train-events-v1.${broadcasterId}`,
	`predictions-channel-v1.${broadcasterId}`,
	`community-points-channel-v1.${broadcasterId}`,
	`raid.${broadcasterId}`,
	`broadcast-settings-update.${broadcasterId}`
];

/** "<prefix>.<uid>.<bid>" bzw. "<prefix>.<bid>" -> Prefix und Broadcaster-ID */
export const parseTopic = (topic: string) => {
	const parts = topic.split(".");
	return {
		prefix: parts[0],
		broadcasterId: (parts.length >= 3) ? parts[2] : parts[1]
	};
};

/**
 * Topics mit Benutzerbindung (Moderator-Ansicht) nimmt Twitch nur mit dem Token der Weboberflaeche an (auth-token-Cookie,
 * client_id kimne78..., laeuft nicht ab); mit dem Token einer eigenen App kommt ERR_BADAUTH (Live-Test 23.11.2026).
 */
export const needsWebToken = (topic: string) => {
	const { prefix } = parseTopic(topic);
	return topic.split(".").length >= 3 || prefix === "chatrooms-user-v1";
};

/** MESSAGE-Frame -> Topic und geparste Nutzlast (die Nutzlast steckt als JSON-String in data.message) */
export const parsePubSubFrame = (raw: string): { type: string; topic?: string; payload?: unknown; nonce?: string; error?: string; } | null => {
	let frame: { type?: string; nonce?: string; error?: string; data?: { topic?: string; message?: string; }; };
	try {
		frame = JSON.parse(raw) as typeof frame;
	}
	catch {
		return null;
	}

	if (!frame.type) {
		return null;
	}
	else if (frame.type !== "MESSAGE") {
		return { type: frame.type, nonce: frame.nonce, error: frame.error };
	}

	try {
		return { type: "MESSAGE", topic: frame.data?.topic, payload: JSON.parse(frame.data?.message ?? "null") };
	}
	catch {
		return { type: "MESSAGE", topic: frame.data?.topic, payload: frame.data?.message };
	}
};

class Connection {
	readonly topics = new Set<string>();
	readonly #owner: PubSub;
	#socket: WebSocket | null = null;
	#pingTimer: NodeJS.Timeout | null = null;
	#pongTimer: NodeJS.Timeout | null = null;
	#reconnectTimer: NodeJS.Timeout | null = null;
	#listenTimer: NodeJS.Timeout | null = null;
	#backoff = RECONNECT_MIN;
	readonly #pending = new Map<string, string[]>(); // Nonce -> Topics
	readonly #queue: string[] = [];

	constructor (owner: PubSub) {
		this.#owner = owner;
	}

	get open () {
		return this.#socket?.readyState === WebSocket.OPEN;
	}

	connect () {
		const socket = new WebSocket(URL_PUBSUB);
		this.#socket = socket;

		socket.on("open", () => {
			this.#backoff = RECONNECT_MIN;
			this.#queue.length = 0;
			this.#queue.push(...this.topics);
			this.#pingTimer = setInterval(() => this.#ping(), PING_INTERVAL);
			this.#pingTimer.unref();
			this.#scheduleListen();
		});
		socket.on("message", data => this.#handle(String(data)));
		socket.on("close", () => {
			this.#clearTimers();
			this.#reconnectTimer = setTimeout(() => this.connect(), this.#backoff);
			this.#reconnectTimer.unref();
			this.#backoff = Math.min(this.#backoff * 2, RECONNECT_MAX);
		});
		socket.on("error", e => console.warn("[pubsub] Fehler", e.message));
	}

	add (topic: string) {
		this.topics.add(topic);
		if (this.open) {
			this.#queue.push(topic);
			this.#scheduleListen();
		}
	}

	remove (topic: string, unlisten = true) {
		this.topics.delete(topic);
		if (unlisten && this.open) {
			this.#socket?.send(JSON.stringify({ type: "UNLISTEN", nonce: crypto.randomBytes(4).toString("hex"), data: { topics: [topic] } }));
		}
	}

	/** Alle Topics mit frischem Token neu anmelden (nach abgelaufenem Token) */
	relisten () {
		if (this.open) {
			this.#queue.push(...this.topics);
			this.#scheduleListen();
		}
	}

	#scheduleListen () {
		if (this.#listenTimer) {
			return;
		}

		this.#listenTimer = setTimeout(() => {
			this.#listenTimer = null;
			void this.#flush();
		}, LISTEN_BATCH_DELAY);
	}

	async #flush () {
		const topics = [...new Set(this.#queue.splice(0))].filter(i => this.topics.has(i));
		if (topics.length === 0 || !this.open) {
			return;
		}

		const token = await getUserToken().catch((e: unknown) => {
			console.warn("[pubsub] Kein Token", e);
			return null;
		});
		if (!token) {
			this.#queue.push(...topics);
			return;
		}
		const webToken = process.env.TWITCH_WEB_TOKEN;

		// Ein LISTEN je Topic: lehnt Twitch eines ab (ERR_BADAUTH), gelten die anderen trotzdem
		for (const topic of topics) {
			const nonce = crypto.randomBytes(8).toString("hex");
			this.#pending.set(nonce, [topic]);
			this.#socket?.send(JSON.stringify({ type: "LISTEN", nonce, data: { topics: [topic], auth_token: (webToken && needsWebToken(topic)) ? webToken : token } }));
		}
	}

	#ping () {
		this.#socket?.send(JSON.stringify({ type: "PING" }));
		this.#pongTimer = setTimeout(() => this.#socket?.terminate(), PONG_TIMEOUT);
	}

	#clearTimers () {
		for (const timer of [this.#pingTimer, this.#pongTimer, this.#listenTimer, this.#reconnectTimer]) {
			if (timer) {
				clearTimeout(timer);
			}
		}
		this.#pingTimer = this.#pongTimer = this.#listenTimer = this.#reconnectTimer = null;
		this.#pending.clear();
	}

	#handle (raw: string) {
		const frame = parsePubSubFrame(raw);
		if (!frame) {
			return;
		}

		switch (frame.type) {
			case "PONG":
				if (this.#pongTimer) {
					clearTimeout(this.#pongTimer);
					this.#pongTimer = null;
				}
				return;
			case "RECONNECT":
				this.#socket?.terminate();
				return;
			case "RESPONSE": {
				const topics = this.#pending.get(frame.nonce ?? "") ?? [];
				this.#pending.delete(frame.nonce ?? "");
				if (frame.error) {
					this.#owner.rejected(this, topics, frame.error);
				}
				return;
			}
			case "MESSAGE":
				if (frame.topic) {
					this.#owner.dispatch(frame.topic, frame.payload);
				}
				return;
		}
	}

	close () {
		this.#clearTimers();
		this.#socket?.removeAllListeners("close");
		this.#socket?.close();
		this.#socket = null;
	}
}

class PubSub {
	#platform: Platform | null = null;
	#selfId = "";
	readonly #connections: Connection[] = [];
	readonly #topicConnection = new Map<string, Connection>();
	#reauthenticating = false;
	readonly #failed = new Set<string>();
	// Ohne Web-Token kommen die Mod-Themen ueber EventSub, in demselben Format
	readonly #modEvents = new ModEvents((topic, payload) => this.dispatch(topic, payload));

	init (platform: Platform) {
		this.#platform = platform;
		this.#selfId = platform.selfId;
	}

	#connection (): Connection {
		const free = this.#connections.find(i => i.topics.size < MAX_TOPICS_PER_CONNECTION);
		if (free) {
			return free;
		}

		const connection = new Connection(this);
		this.#connections.push(connection);
		connection.connect();
		return connection;
	}

	subscribeTopic (topic: string) {
		if (this.#topicConnection.has(topic) || this.#failed.has(topic)) {
			return;
		}

		const connection = this.#connection();
		this.#topicConnection.set(topic, connection);
		connection.add(topic);
	}

	subscribeChannel (channel: Channel) {
		if (!channel.Specific_ID) {
			return;
		}

		const viaEventSub = !process.env.TWITCH_WEB_TOKEN;
		for (const topic of channelTopics(this.#selfId, channel.Specific_ID)) {
			if (!viaEventSub || !REPLACED_TOPIC_PREFIXES.has(parseTopic(topic).prefix)) {
				this.subscribeTopic(topic);
			}
		}

		if (viaEventSub && (channel.Mode === "Moderator" || channel.Specific_ID === this.#selfId)) {
			this.#modEvents.watch(this.#selfId, channel.Specific_ID);
		}
	}

	unsubscribeChannel (channel: Channel) {
		if (!channel.Specific_ID) {
			return;
		}

		for (const topic of channelTopics(this.#selfId, channel.Specific_ID)) {
			this.#topicConnection.get(topic)?.remove(topic);
			this.#topicConnection.delete(topic);
		}
		this.#modEvents.unwatch(channel.Specific_ID);
	}

	/** Nicht channelgebunden: Chatroom-Zustand des eigenen Kontos (z. B. wenn der Account irgendwo gebannt wird) */
	subscribeSelf () {
		if (this.#selfId) {
			this.subscribeTopic(`chatrooms-user-v1.${this.#selfId}`);
		}
	}

	/**
	 * LISTEN abgelehnt. ERR_BADAUTH bei einem festen Token heisst: Twitch akzeptiert die Token-App fuer dieses Topic nicht
	 * (chat_moderator_actions und automod-queue verlangen seit der PubSub-Abschaltung das Token der Twitch-Weboberflaeche).
	 * Dann einmal warnen und das Topic fallen lassen, statt endlos neu anzumelden.
	 */
	rejected (connection: Connection, topics: string[], error: string) {
		const refreshable = !process.env.TWITCH_USER_TOKEN;
		for (const topic of topics) {
			if (error === "ERR_BADAUTH" && refreshable) {
				void this.reauthenticate();
				continue;
			}

			console.warn(`[pubsub] LISTEN abgelehnt (${error}): ${topic}`);
			connection.remove(topic, false);
			this.#topicConnection.delete(topic);
			this.#failed.add(topic);
		}
	}

	/** Anmeldung abgelehnt (meist abgelaufener Token): Token frisch holen und alle Topics neu anmelden */
	async reauthenticate () {
		if (this.#reauthenticating) {
			return;
		}

		this.#reauthenticating = true;
		try {
			await invalidateUserToken();
			for (const connection of this.#connections) {
				connection.relisten();
			}
		}
		finally {
			setTimeout(() => {
				this.#reauthenticating = false;
			}, 10_000).unref();
		}
	}

	dispatch (topic: string, payload: unknown) {
		const platform = this.#platform;
		if (!platform) {
			return;
		}

		const { prefix, broadcasterId } = parseTopic(topic);
		const channel = (prefix === "chatrooms-user-v1") ? null : sb.Channel.getBySpecificId(broadcasterId, platform);
		const base = { platform, channel, topic, broadcasterId, payload };

		if (LOG_RAW) {
			console.log(`[pubsub-raw] ${topic}: ${JSON.stringify(payload)}`);
		}

		sb.ChatModule.dispatchPubSub("raw", base);

		// Live-Status der gejointen Channels (wie scriptorex: stream-up/stream-down aus video-playback-by-id)
		const playback = (prefix === "video-playback-by-id") ? (payload as { type?: string; } | null)?.type : null;
		if (channel && (playback === "stream-up" || playback === "stream-down")) {
			(platform as { setStreamState?: (id: string, online: boolean) => void; }).setStreamState?.(broadcasterId, playback === "stream-up");
		}

		const event = PUBSUB_EVENTS[prefix as keyof typeof PUBSUB_EVENTS] as PubSubEventName | undefined;
		if (event) {
			sb.ChatModule.dispatchPubSub(event, base);
		}
	}

	status () {
		return {
			connections: this.#connections.length,
			open: this.#connections.filter(i => i.open).length,
			topics: this.#topicConnection.size,
			rejected: [...this.#failed],
			eventsub: this.#modEvents.status()
		};
	}
}

export const pubsub = new PubSub();
