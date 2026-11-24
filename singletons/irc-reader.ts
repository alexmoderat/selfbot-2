import { AlternateMessageModifier, ChatClient, SlowModeRateLimiter, type PrivmsgMessage, type UsernoticeMessage } from "@kararty/dank-twitch-irc";

import { getConfig } from "../config.ts";
import { getUserToken } from "../platforms/twitch-utils.ts";
import type { ChatMessageEvent, ChatNotificationEvent, TwitchBadge } from "../platforms/twitch-utils.ts";

/**
 * IRC ueber @kararty/dank-twitch-irc, aufgebaut wie in DontAddThisBot (ChatClient, verifiedBot-Limits,
 * AlternateMessageModifier gegen verworfene Doppelnachrichten, SlowModeRateLimiter). Die Bibliothek uebernimmt
 * Join-Limits, Reconnect, PING/PONG und das Senden. Hier bleibt nur die Umwandlung ins EventSub-Format, damit die
 * Plattform Nachrichten aus IRC und EventSub gleich behandelt (gleiche Message-ID, die Doppel-Erkennung greift).
 * Mit transport "irc" liest die Verbindung alle Channels und sendet auch selbst (say).
 */
const TOKEN_REFRESH_INTERVAL = 30 * 60_000;
// Twitch laesst 20 Joins je 10 s zu (verifizierte Bots 2000) und ignoriert den Rest still - die Bibliothek bremst Joins nicht selbst
const isDefaultLimits = () => getConfig().values.irc.rateLimits === "default";
// Selbstregelndes Join-Tempo: schnell starten (Twitch laesst anfangs mehr durch), bei Fehlern bremsen (Limit 20 Joins/10 s), bei Erfolg wieder
// beschleunigen; verifizierte Bots (2000/10 s) brauchen kaum Abstand. Live-Log 21.11.2026: der Live-Bot kam auf 60 Joins/min.
const JOIN_FAST = 100;
const JOIN_SLOW = 600;
const joinMinSpacing = () => (isDefaultLimits()) ? JOIN_FAST : 8;

export type IrcHandlers = {
	message: (event: ChatMessageEvent, firstMessage: boolean) => void;
	notice: (event: ChatNotificationEvent) => void;
	/** NOTICE mit msg-id im Channel (wie DontAddThisBot: msg_banned, msg_channel_suspended, msg_rejected_mandatory) */
	roomNotice?: (channel: string, messageId: string) => void;
	/** Der Bot selbst wurde in einem Channel gebannt (durationSeconds null) oder getimeoutet (CLEARCHAT auf den Bot) */
	selfCleared?: (channel: string, durationSeconds: number | null) => void;
	/** Mod-Status des Bots laut USERSTATE (Badge moderator) */
	userstate?: (channel: string, isMod: boolean) => void;
};

export type SelfRole = "moderator" | "vip" | "none";

type Tags = Record<string, string | null | undefined>;

// dank-twitch-irc schreibt alle Tag-Schluessel klein (msg-param-viewerCount -> msg-param-viewercount)
const tag = (tags: Tags, key: string) => tags[key.toLowerCase()] ?? undefined;

const toBadges = (badges: { name: string; version: string; }[], info: { name: string; version: string; }[]): TwitchBadge[] => {
	const infos = new Map(info.map(i => [i.name, i.version]));
	return Array.from(badges, i => ({ set_id: i.name, id: i.version, info: infos.get(i.name) ?? "" }));
};

/** PRIVMSG -> EventSub-Form von channel.chat.message (/me ohne ACTION-Klammer, Typ "action") */
export const toChatMessageEvent = (msg: PrivmsgMessage): ChatMessageEvent => {
	const tags = msg.ircTags as Tags;
	const parent = tag(tags, "reply-parent-msg-id");
	return {
		broadcaster_user_id: msg.channelID,
		broadcaster_user_login: msg.channelName,
		chatter_user_id: msg.senderUserID,
		chatter_user_login: msg.senderUsername,
		chatter_user_name: msg.displayName || msg.senderUsername,
		message_id: msg.messageID,
		message: { text: msg.messageText },
		message_type: (msg.isAction) ? "action" : "text",
		badges: toBadges(msg.badges, msg.badgeInfo),
		color: msg.colorRaw,
		reply: (parent) ? { parent_message_id: parent } : null,
		source_broadcaster_user_id: tag(tags, "source-room-id") || null,
		emotes_raw: msg.emotesRaw
	};
};

/** USERNOTICE (sub, resub, subgift, raid) -> EventSub-Form von channel.chat.notification */
export const toChatNotificationEvent = (msg: UsernoticeMessage): ChatNotificationEvent | null => {
	const tags = msg.ircTags as Tags;
	const types: Record<string, string> = { sub: "sub", resub: "resub", subgift: "sub_gift", raid: "raid" };
	const type = types[msg.messageTypeID];
	if (!type) {
		return null;
	}

	const months = Number(tag(tags, "msg-param-cumulative-months") ?? tag(tags, "msg-param-months") ?? 0) || undefined;
	const tier = tag(tags, "msg-param-sub-plan");
	return {
		broadcaster_user_id: msg.channelID,
		chatter_user_id: msg.senderUserID,
		chatter_user_login: msg.senderUsername,
		chatter_user_name: msg.displayName || msg.senderUsername,
		notice_type: type,
		message: { text: msg.messageText ?? "" },
		sub: (type === "sub") ? { sub_tier: tier, duration_months: months } : null,
		resub: (type === "resub") ? { sub_tier: tier, cumulative_months: months } : null,
		sub_gift: (type === "sub_gift")
			? { sub_tier: tier, recipient_user_name: tag(tags, "msg-param-recipient-display-name"), recipient_user_login: tag(tags, "msg-param-recipient-user-name") }
			: null,
		raid: (type === "raid")
			? { user_login: tag(tags, "msg-param-login"), user_name: tag(tags, "msg-param-displayName"), viewer_count: Number(tag(tags, "msg-param-viewerCount") ?? 0) }
			: null,
		source_broadcaster_user_id: tag(tags, "source-room-id") || null
	};
};

class IrcReader {
	#client: ChatClient | null = null;
	/** Gewuenschte Channels: join() kommt vor dem Start (Token wird asynchron geholt), also merken und beim Start nachholen */
	readonly #wanted = new Set<string>();
	#refreshTimer: NodeJS.Timeout | null = null;
	#syncTimer: NodeJS.Timeout | null = null;
	readonly #roles = new Map<string, SelfRole>();
	#priority: (login: string) => number = () => 1;

	async start (nick: string, handlers: IrcHandlers) {
		if (this.#client) {
			return;
		}

		const token = await getUserToken();
		const client = new ChatClient({
			username: nick.toLowerCase(),
			password: `oauth:${token}`,
			rateLimits: getConfig().values.irc.rateLimits,
			// Mehrere IRC-Verbindungen statt einer grossen: fookstee/drapsnatt liegen bei etwa 24-27 Channels je Verbindung
			maxChannelCountPerConnection: getConfig().values.irc.maxChannelsPerConnection,
			ignoreUnhandledPromiseRejections: true
		});
		client.use(new AlternateMessageModifier(client));
		client.use(new SlowModeRateLimiter(client, 10));

		client.on("PRIVMSG", msg => handlers.message(toChatMessageEvent(msg), tag(msg.ircTags as Tags, "first-msg") === "1"));
		client.on("USERNOTICE", (msg) => {
			const event = toChatNotificationEvent(msg);
			if (event) {
				handlers.notice(event);
			}
		});
		// Wie DontAddThisBot (events/*.js): JOIN/PART protokollieren, NOTICE und CLEARCHAT auf den Bot auswerten, USERSTATE als Rollenstand
		client.on("JOIN", msg => console.log(`[irc] Joined channel ${msg.channelName}`));
		client.on("PART", msg => console.warn(`[irc] Left channel ${msg.channelName}`));
		client.on("NOTICE", (msg) => {
			if (msg.messageID && msg.channelName) {
				handlers.roomNotice?.(msg.channelName, msg.messageID);
			}
		});
		client.on("CLEARCHAT", (msg) => {
			if (msg.targetUsername === nick.toLowerCase()) {
				handlers.selfCleared?.(msg.channelName, msg.banDuration ?? null);
			}
		});
		client.on("USERSTATE", (msg) => {
			this.#roles.set(msg.channelName, (msg.isMod) ? "moderator" : (msg.badges.hasVIP) ? "vip" : "none");
			handlers.userstate?.(msg.channelName, msg.isMod);
		});
		client.on("error", (e: Error) => console.warn("[irc] Fehler", e.message));
		client.on("ready", () => console.log(`[irc] Verbunden als ${nick}`));

		this.#client = client;
		client.connect();
		void this.#joinAll();

		// Neue Verbindungen (Reconnect) lesen das Passwort aus der geteilten Konfiguration: Token aktuell halten
		this.#refreshTimer = setInterval(() => {
			void getUserToken().then((fresh) => {
				(client.configuration as { password?: string; }).password = `oauth:${fresh}`;
			}).catch((e: unknown) => console.warn("[irc] Token nicht erneuerbar", e));
		}, TOKEN_REFRESH_INTERVAL);
		this.#refreshTimer.unref();
	}

	/**
	 * Alle gewuenschten Channels joinen - wie DontAddThisBot (JoinChannels.js): nacheinander (8 ms bei verifizierten Bots, sonst 550 ms wegen 20 Joins/10 s), join() ohne await,
	 * Fehler nur melden. Alle 250 gleichzeitig abzusetzen laeuft in das 2-s-Zeitlimit der Bibliothek. Danach holt ein Abgleich
	 * jede Minute Channels nach, die nicht gejoint sind.
	 */
	/** Reihenfolge der Joins: kleinere Zahl zuerst (live, dann Moderator, dann der Rest) */
	setPriority (priority: (login: string) => number) {
		this.#priority = priority;
	}

	async #tryJoin (login: string) {
		try {
			await this.#client?.join(login);
			return true;
		}
		catch {
			return false;
		}
	}

	async #joinAll () {
		const order = [...this.#wanted].sort((a, b) => this.#priority(a) - this.#priority(b));
		const started = Date.now();
		let spacing = joinMinSpacing();
		let failed = 0;
		const pending: Promise<void>[] = [];
		for (const login of order) {
			if (this.#client?.joinedChannels.has(login)) {
				continue;
			}

			await new Promise(resolve => setTimeout(resolve, spacing));
			pending.push(this.#tryJoin(login).then((success) => {
				if (success) {
					spacing = Math.max(joinMinSpacing(), spacing * 0.96);
				}
				else {
					failed++;
					spacing = Math.min(JOIN_SLOW, (spacing * 1.5) + 20);
				}
			}));
		}

		await Promise.allSettled(pending);
		// Zweiter Durchgang fuer die, die Twitch ignoriert hat (im langsamen Takt)
		let retried = 0;
		for (const login of order) {
			if (this.#client && !this.#client.joinedChannels.has(login)) {
				retried++;
				await new Promise(resolve => setTimeout(resolve, JOIN_SLOW));
				await this.#tryJoin(login);
			}
		}

		console.log(`[irc] Join-Durchlauf: ${this.#client?.joinedChannels.size ?? 0}/${order.length} in ${Math.round((Date.now() - started) / 1000)} s, ${failed} verzoegert, ${retried} im zweiten Durchgang, Abstand zuletzt ${Math.round(spacing)} ms`);

		this.#syncTimer ??= setInterval(() => {
			for (const login of this.#wanted) {
				if (this.#client && !this.#client.joinedChannels.has(login)) {
					this.join(login);
				}
			}
		}, 60_000);
		this.#syncTimer.unref();
	}

	/** Channel mitlesen (Login ohne #); doppelte Aufrufe sind harmlos */
	join (login: string) {
		this.#wanted.add(login.toLowerCase());
		void this.#client?.join(login.toLowerCase()).catch((e: unknown) => console.warn(`[irc] Join ${login} fehlgeschlagen`, e));
	}

	part (login: string) {
		this.#wanted.delete(login.toLowerCase());
		void this.#client?.part(login.toLowerCase()).catch((e: unknown) => console.warn(`[irc] Part ${login} fehlgeschlagen`, e));
	}

	/** Nachricht senden (nur transport "irc"); Limits und Doppelnachrichten regeln die Mixins */
	say (login: string, text: string, replyTo: string | null = null) {
		const client = this.#client;
		if (!client) {
			return Promise.reject(new Error("IRC nicht gestartet"));
		}

		return client.say(login.toLowerCase(), text.replaceAll(/[\r\n]+/g, " "), replyTo ?? undefined);
	}

	/** Rolle des Bots im Channel laut letztem USERSTATE (wie DontAddThisBot is_mod/is_vip) */
	roleIn (login: string): SelfRole | null {
		return this.#roles.get(login.toLowerCase()) ?? null;
	}

	status () {
		return { connected: Boolean(this.#client?.ready), connections: this.#client?.connections.length ?? 0, wanted: this.#client?.wantedChannels.size ?? 0, moderator: [...this.#roles.values()].filter(i => i === "moderator").length, joined: this.#client?.joinedChannels.size ?? 0 };
	}

	stop () {
		if (this.#refreshTimer) {
			clearInterval(this.#refreshTimer);
		}
		if (this.#syncTimer) {
			clearInterval(this.#syncTimer);
			this.#syncTimer = null;
		}
		this.#client?.close();
		this.#client = null;
	}
}

export const ircReader = new IrcReader();
