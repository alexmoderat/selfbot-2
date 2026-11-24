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
// Join wie DontAddThisBot (src/clients/JoinChannels.js, am 24.11.2026 mit dem echten Code gemessen: 250 Channels in ~130 s):
// alle JOINs mit 8 ms Abstand abschicken, Fehler (Timeout nach 2 s) ignorieren und verspaetete Antworten von Twitch ueber das
// JOIN-Ereignis eintragen. Twitch beantwortet die JOINs im eigenen Takt (20 je 10 s, in der Reihenfolge des Eingangs). Kein
// zweiter Durchgang und keine Wiederholung vor Ablauf von RESYNC_AFTER: neue JOINs wuerden nur die Warteschlange verlaengern.
const JOIN_SPACING = 8;
const RESYNC_AFTER = 240_000;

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
// Bibliothek 4.x schrieb alle Tag-Schluessel klein, ab 6.x bleibt die Schreibweise von Twitch erhalten: beide Varianten lesen
const tag = (tags: Tags, key: string) => tags[key] ?? tags[key.toLowerCase()] ?? undefined;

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
			// Mehrere IRC-Verbindungen statt einer grossen: fookstee/drapsnatt liegen bei etwa 24-27 Channels je Verbindung (config irc.maxChannelsPerConnection).
			// Der Join-Begrenzer der Bibliothek (ab 6.x) gilt je Client, das Joinen bleibt damit im Takt von 20 je 10 s.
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
		client.on("JOIN", (msg) => {
			// Wie DontAddThisBot (events/JOIN.js): auch verspaetete Antworten tragen den Channel ein
			client.joinedChannels.add(msg.channelName);
			console.log(`[irc] Joined channel ${msg.channelName}`);
		});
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
		client.on("error", (e: Error) => {
			// JoinError (Timeout nach 2 s): Twitch antwortet spaeter, der Channel kommt ueber das JOIN-Ereignis
			if (e.name !== "JoinError") {
				console.warn("[irc] Fehler", e.message);
			}
		});
		client.on("ready", () => console.log(`[irc] Verbunden als ${nick}`));

		this.#client = client;
		client.connect();
		// Wie DontAddThisBot: Joins erst, wenn die erste Verbindung angemeldet ist (davor abgeschickte JOINs bleiben bei 60 stehen)
		client.once("ready", () => void this.#joinAll());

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

	async #joinAll () {
		const order = [...this.#wanted].sort((a, b) => this.#priority(a) - this.#priority(b));
		const started = Date.now();
		let sent = 0;
		for (const login of order) {
			if (this.#client?.joinedChannels.has(login)) {
				continue;
			}

			await new Promise(resolve => setTimeout(resolve, JOIN_SPACING));
			sent++;
			void this.#client?.join(login).catch(() => {});
		}

		console.log(`[irc] ${sent} Joins abgeschickt in ${Math.round((Date.now() - started) / 1000)} s`);
		// Zusammenfassung, sobald alle drin sind (oder nach 5 Minuten), danach holt der Abgleich Nachzuegler nach
		const report = setInterval(() => {
			const joined = this.#client?.joinedChannels.size ?? 0;
			if (joined >= order.length || Date.now() - started > 300_000) {
				clearInterval(report);
				console.log(`[irc] Join-Durchlauf: ${joined}/${order.length} in ${Math.round((Date.now() - started) / 1000)} s`);
			}
		}, 2000);
		report.unref();

		setTimeout(() => {
			this.#syncTimer ??= setInterval(() => {
				for (const login of this.#wanted) {
					if (this.#client && !this.#client.joinedChannels.has(login)) {
						this.join(login);
					}
				}
			}, 60_000);
			this.#syncTimer.unref();
		}, Math.max(0, RESYNC_AFTER - (Date.now() - started))).unref();
	}

	/** Channel mitlesen (Login ohne #); doppelte Aufrufe sind harmlos */
	join (login: string) {
		this.#wanted.add(login.toLowerCase());
		void this.#client?.join(login.toLowerCase()).catch(() => {});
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

		const clean = text.replaceAll(/[\r\n]+/g, " ");
		return (replyTo) ? client.reply(login.toLowerCase(), replyTo, clean) : client.say(login.toLowerCase(), clean);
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
