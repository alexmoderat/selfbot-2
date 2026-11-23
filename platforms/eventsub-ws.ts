import WebSocket from "ws";

import { getUserToken } from "./twitch-utils.ts";
import type { FollowEvent } from "./twitch-utils.ts";

/**
 * EventSub ueber WebSocket - nur fuer channel.follow (v2). Chat, Subs und Raids kommen per IRC, Stream-Status und
 * Mod-Aktionen per PubSub. channel.follow braucht den Scope moderator:read:followers und der Bot muss im Channel
 * Moderator sein (sonst 403 beim Abo). WebSocket-Abos verlangen ein User-Token.
 * Ablauf: session_welcome -> Abos mit der Session-ID anlegen; session_reconnect -> zur neuen URL wechseln (Abos bleiben);
 * bleibt eine Keepalive-Nachricht aus, wird neu verbunden.
 */
const URL_EVENTSUB = "wss://eventsub.wss.twitch.tv/ws";
const KEEPALIVE_SECONDS = 30;
const KEEPALIVE_SLACK = 5000;
const RECONNECT_MIN = 1000;
const RECONNECT_MAX = 60_000;
const FORBIDDEN_RETRY = 6 * 60 * 60_000;
const SUBSCRIBE_DELAY = 100;

export type FollowHandler = (event: FollowEvent) => void;

type Frame = {
	metadata: { message_type: string; };
	payload: {
		session?: { id: string; keepalive_timeout_seconds?: number | null; reconnect_url?: string | null; };
		subscription?: { type: string; status?: string; condition?: Record<string, string>; };
		event?: unknown;
	};
};

export const parseFrame = (raw: string): Frame | null => {
	try {
		const frame = JSON.parse(raw) as Frame;
		return (frame?.metadata?.message_type) ? frame : null;
	}
	catch {
		return null;
	}
};

export class EventSubSocket {
	readonly #selfId: string;
	readonly #onFollow: FollowHandler;
	readonly #wanted = new Set<string>(); // Broadcaster-IDs
	readonly #active = new Set<string>(); // Broadcaster-IDs mit bestaetigtem Abo auf der aktuellen Session
	readonly #forbidden = new Map<string, number>();
	#socket: WebSocket | null = null;
	#sessionId: string | null = null;
	#watchdog: NodeJS.Timeout | null = null;
	#keepaliveMs = (KEEPALIVE_SECONDS * 1000) + KEEPALIVE_SLACK;
	#backoff = RECONNECT_MIN;
	#stopped = false;
	#syncing = false;

	constructor (selfId: string, onFollow: FollowHandler) {
		this.#selfId = selfId;
		this.#onFollow = onFollow;
	}

	/** Channel fuer Follows vormerken; verbindet beim ersten Aufruf */
	watch (broadcasterId: string) {
		this.#wanted.add(broadcasterId);
		if (!this.#socket) {
			this.#connect(`${URL_EVENTSUB}?keepalive_timeout_seconds=${KEEPALIVE_SECONDS}`);
		}
		else if (this.#sessionId) {
			void this.#sync();
		}
	}

	unwatch (broadcasterId: string) {
		this.#wanted.delete(broadcasterId);
		this.#active.delete(broadcasterId);
		// Abos der WebSocket-Session verschwinden mit ihr; fuer ein einzelnes reicht das Ignorieren in handleNotification
	}

	status () {
		return { connected: this.#socket?.readyState === WebSocket.OPEN, session: this.#sessionId, wanted: this.#wanted.size, active: this.#active.size };
	}

	stop () {
		this.#stopped = true;
		this.#clearWatchdog();
		this.#socket?.close();
		this.#socket = null;
	}

	#connect (url: string, reconnecting = false) {
		const socket = new WebSocket(url);
		const previous = this.#socket;
		if (!reconnecting) {
			this.#socket = socket;
		}

		socket.on("open", () => this.#armWatchdog(socket));
		socket.on("message", data => this.#handle(socket, String(data), reconnecting, previous));
		socket.on("close", () => {
			if (this.#socket !== socket || this.#stopped) {
				return;
			}

			this.#clearWatchdog();
			this.#sessionId = null;
			this.#active.clear();
			console.warn(`[eventsub-ws] Verbindung getrennt, neuer Versuch in ${this.#backoff / 1000} s`);
			setTimeout(() => this.#connect(`${URL_EVENTSUB}?keepalive_timeout_seconds=${KEEPALIVE_SECONDS}`), this.#backoff).unref();
			this.#backoff = Math.min(this.#backoff * 2, RECONNECT_MAX);
		});
		socket.on("error", e => console.warn("[eventsub-ws] Fehler", e.message));
	}

	#armWatchdog (socket: WebSocket) {
		this.#clearWatchdog();
		this.#watchdog = setTimeout(() => socket.terminate(), this.#keepaliveMs);
		this.#watchdog.unref();
	}

	#clearWatchdog () {
		if (this.#watchdog) {
			clearTimeout(this.#watchdog);
			this.#watchdog = null;
		}
	}

	#handle (socket: WebSocket, raw: string, reconnecting: boolean, previous: WebSocket | null) {
		const frame = parseFrame(raw);
		if (!frame) {
			return;
		}

		if (this.#socket === socket || reconnecting) {
			this.#armWatchdog((reconnecting) ? socket : this.#socket as WebSocket);
		}

		switch (frame.metadata.message_type) {
			case "session_welcome": {
				const session = frame.payload.session;
				if (!session) {
					return;
				}

				this.#backoff = RECONNECT_MIN;
				this.#keepaliveMs = ((session.keepalive_timeout_seconds ?? KEEPALIVE_SECONDS) * 1000) + KEEPALIVE_SLACK;
				if (reconnecting) {
					// Neue Verbindung nach session_reconnect: Abos sind uebernommen, die alte schliessen
					this.#socket = socket;
					previous?.close();
					this.#armWatchdog(socket);
				}
				else {
					this.#sessionId = session.id;
					this.#active.clear();
					void this.#sync();
				}
				return;
			}
			case "session_reconnect": {
				const url = frame.payload.session?.reconnect_url;
				if (url) {
					this.#connect(url, true);
				}
				return;
			}
			case "notification":
				if (frame.payload.subscription?.type === "channel.follow") {
					const event = frame.payload.event as FollowEvent;
					if (this.#wanted.has(event.broadcaster_user_id)) {
						this.#onFollow(event);
					}
				}
				return;
			case "revocation":
				console.warn("[eventsub-ws] Abo widerrufen", frame.payload.subscription);
				this.#active.delete(frame.payload.subscription?.condition?.broadcaster_user_id ?? "");
				return;
		}
	}

	/** Fehlende Follow-Abos fuer die aktuelle Session anlegen (gedrosselt, 403 wird sechs Stunden nicht wiederholt) */
	async #sync () {
		if (this.#syncing || !this.#sessionId) {
			return;
		}

		this.#syncing = true;
		try {
			for (const broadcasterId of [...this.#wanted]) {
				if (this.#active.has(broadcasterId) || (this.#forbidden.get(broadcasterId) ?? 0) > Date.now()) {
					continue;
				}

				const result = await this.#subscribe(broadcasterId);
				if (result === "ok") {
					this.#active.add(broadcasterId);
				}
				else if (result === "forbidden") {
					this.#forbidden.set(broadcasterId, Date.now() + FORBIDDEN_RETRY);
				}
				await new Promise(resolve => setTimeout(resolve, SUBSCRIBE_DELAY));
			}
		}
		finally {
			this.#syncing = false;
		}
	}

	async #subscribe (broadcasterId: string): Promise<"ok" | "forbidden" | "failed"> {
		const post = async () => await core.Got.get("Helix")<{ message?: string; }>({
			method: "POST",
			url: "eventsub/subscriptions",
			json: {
				type: "channel.follow",
				version: "2",
				condition: { broadcaster_user_id: broadcasterId, moderator_user_id: this.#selfId },
				transport: { method: "websocket", session_id: this.#sessionId }
			}
		});

		// getUserToken sorgt fuer ein gueltiges Token, der Helix-Got liest es selbst
		await getUserToken();
		const response = await post();
		if (response.ok) {
			return "ok";
		}
		else if (response.statusCode === 403) {
			console.warn(`[eventsub-ws] channel.follow fuer ${broadcasterId} abgelehnt (403, kein Moderator oder Scope fehlt)`);
			return "forbidden";
		}

		console.warn("[eventsub-ws] Abo fehlgeschlagen", { broadcasterId, statusCode: response.statusCode, body: response.body });
		return "failed";
	}
}
