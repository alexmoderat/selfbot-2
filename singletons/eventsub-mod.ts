import { EventSubSocket, subscriptionKey } from "../platforms/eventsub-ws.ts";
import { MOD_SUBSCRIPTIONS, toPubSub } from "../utils/eventsub-mod.ts";

/**
 * Mod-Themen ueber EventSub-WebSocket, wenn kein TWITCH_WEB_TOKEN gesetzt ist. Twitch erlaubt je Konto und Client-ID
 * drei Verbindungen mit je 300 Abos; eine bleibt fuer channel.follow frei, bleiben 600 Abos (rund 85 Mod-Channels).
 */
const MAX_SOCKETS = 2;
const MAX_PER_SOCKET = 300;

export class ModEvents {
	readonly #sockets: EventSubSocket[] = [];
	readonly #dispatch: (topic: string, payload: unknown) => void;
	#selfId = "";

	constructor (dispatch: (topic: string, payload: unknown) => void) {
		this.#dispatch = dispatch;
	}

	#socketFor (key: string) {
		const existing = this.#sockets.find(i => i.has(key)) ?? this.#sockets.find(i => i.size < MAX_PER_SOCKET);
		if (existing || this.#sockets.length >= MAX_SOCKETS) {
			return existing ?? null;
		}

		const socket = new EventSubSocket((type, event, sentAt) => {
			const translated = toPubSub(this.#selfId, type, event, sentAt);
			if (translated) {
				this.#dispatch(translated.topic, translated.payload);
			}
		});
		this.#sockets.push(socket);
		return socket;
	}

	watch (selfId: string, broadcasterId: string) {
		this.#selfId = selfId;
		for (const { type, version } of MOD_SUBSCRIPTIONS) {
			const socket = this.#socketFor(subscriptionKey(type, broadcasterId));
			if (!socket) {
				console.warn(`[eventsub-mod] Kein Platz mehr fuer ${type} in ${broadcasterId}`);
				continue;
			}
			socket.add({ type, version, condition: { broadcaster_user_id: broadcasterId, moderator_user_id: selfId } });
		}
	}

	unwatch (broadcasterId: string) {
		for (const { type } of MOD_SUBSCRIPTIONS) {
			for (const socket of this.#sockets) {
				socket.remove(subscriptionKey(type, broadcasterId));
			}
		}
	}

	status () {
		return this.#sockets.map(i => i.status());
	}
}
