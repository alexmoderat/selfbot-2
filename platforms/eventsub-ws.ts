import WebSocket from "ws";

import { getUserToken } from "./twitch-utils.ts";

/**
 * EventSub ueber WebSocket: channel.follow (platforms/twitch.ts) und die Mod-Themen (singletons/eventsub-mod.ts).
 * Chat, Subs und Raids kommen per IRC, Stream-Status per PubSub. Die Abos brauchen ein User-Token und in der Regel
 * Moderator-Rechte des Bots im Channel (sonst 403 beim Abo). Je Verbindung laesst Twitch 300 Abos zu.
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

export type Subscription = { type: string; version: string; condition: Record<string, string>; };
export type NotificationHandler = (type: string, event: unknown, sentAt: number) => void;

export const subscriptionKey = (type: string, broadcasterId: string) => `${type}|${broadcasterId}`;

type Frame = {
	metadata: { message_type: string; message_timestamp?: string; };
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
	readonly #onNotification: NotificationHandler;
	readonly #wanted = new Map<string, Subscription>(); // Schluessel type|broadcasterId
	readonly #active = new Set<string>(); // auf der aktuellen Session bestaetigt
	readonly #forbidden = new Map<string, number>();
	#socket: WebSocket | null = null;
	#sessionId: string | null = null;
	#watchdog: NodeJS.Timeout | null = null;
	#keepaliveMs = (KEEPALIVE_SECONDS * 1000) + KEEPALIVE_SLACK;
	#backoff = RECONNECT_MIN;
	#stopped = false;
	#syncing = false;
	#dirty = false;

	constructor (onNotification: NotificationHandler) {
		this.#onNotification = onNotification;
	}

	get size () {
		return this.#wanted.size;
	}

	has (key: string) {
		return this.#wanted.has(key);
	}

	/** Abo vormerken; verbindet beim ersten Aufruf */
	add (subscription: Subscription) {
		this.#wanted.set(subscriptionKey(subscription.type, subscription.condition.broadcaster_user_id), subscription);
		if (!this.#socket) {
			this.#connect(`${URL_EVENTSUB}?keepalive_timeout_seconds=${KEEPALIVE_SECONDS}`);
		}
		else if (this.#sessionId) {
			void this.#sync();
		}
	}

	/** Abos der WebSocket-Session verschwinden mit ihr; fuer ein einzelnes reicht das Ignorieren der Notification */
	remove (key: string) {
		this.#wanted.delete(key);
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
			case "notification": {
				const type = frame.payload.subscription?.type ?? "";
				const event = frame.payload.event as { broadcaster_user_id?: string; } | undefined;
				if (event && this.#wanted.has(subscriptionKey(type, event.broadcaster_user_id ?? ""))) {
					this.#onNotification(type, event, Date.parse(frame.metadata.message_timestamp ?? "") || Date.now());
				}
				return;
			}
			case "revocation": {
				console.warn("[eventsub-ws] Abo widerrufen", frame.payload.subscription);
				const revoked = frame.payload.subscription;
				this.#active.delete(subscriptionKey(revoked?.type ?? "", revoked?.condition?.broadcaster_user_id ?? ""));
				return;
			}
		}
	}

	/** Fehlende Abos fuer die aktuelle Session anlegen (gedrosselt, 403 wird sechs Stunden nicht wiederholt) */
	async #sync () {
		if (this.#syncing) {
			this.#dirty = true; // waehrend des Laufs dazugekommen: danach noch einmal
			return;
		}
		else if (!this.#sessionId) {
			return;
		}

		this.#syncing = true;
		let added = 0;
		try {
			do {
				this.#dirty = false;
				for (const [key, subscription] of [...this.#wanted]) {
					if (this.#active.has(key) || (this.#forbidden.get(key) ?? 0) > Date.now()) {
						continue;
					}

					const result = await this.#subscribe(subscription);
					if (result === "ok") {
						this.#active.add(key);
						added++;
					}
					else if (result === "forbidden") {
						this.#forbidden.set(key, Date.now() + FORBIDDEN_RETRY);
					}
					await new Promise(resolve => setTimeout(resolve, SUBSCRIBE_DELAY));
				}
			} while (this.#dirty);
		}
		finally {
			this.#syncing = false;
			if (added > 0) {
				console.log(`[eventsub-ws] ${added} Abo(s) angelegt, ${this.#active.size}/${this.#wanted.size} aktiv`);
			}
		}
	}

	async #subscribe (subscription: Subscription): Promise<"ok" | "forbidden" | "failed"> {
		const post = async () => await core.Got.get("Helix")<{ message?: string; }>({
			method: "POST",
			url: "eventsub/subscriptions",
			json: { ...subscription, transport: { method: "websocket", session_id: this.#sessionId } }
		});

		// getUserToken sorgt fuer ein gueltiges Token, der Helix-Got liest es selbst
		await getUserToken();
		const response = await post();
		// 409: Abo besteht auf dieser Session schon (nach remove und erneutem add)
		if (response.ok || response.statusCode === 409) {
			return "ok";
		}

		const broadcasterId = subscription.condition.broadcaster_user_id;
		if (response.statusCode === 403) {
			console.warn(`[eventsub-ws] ${subscription.type} fuer ${broadcasterId} abgelehnt (403, kein Moderator oder Scope fehlt)`);
			return "forbidden";
		}

		console.warn("[eventsub-ws] Abo fehlgeschlagen", { type: subscription.type, broadcasterId, statusCode: response.statusCode, body: response.body });
		return "failed";
	}
}
