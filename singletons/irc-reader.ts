import WebSocket from "ws";
import { getUserToken } from "../platforms/twitch-utils.ts";
import type { ChatMessageEvent, ChatNotificationEvent, TwitchBadge } from "../platforms/twitch-utils.ts";

/**
 * IRC nur zum Mitlesen (Block 10, alexmoderat 24.10.2026: "IRC-Verbindung nur zum Mitlesen der Channels, in denen der
 * Bot kein Mod ist, wie sb-v2"). Twitch liefert channel.chat.message per EventSub nur, wenn der Bot dort Mod ist oder
 * der Broadcaster channel:bot erlaubt hat - sonst 403. Fuer genau diese Channels liest diese Verbindung mit; gesendet
 * wird weiter ueber Helix, hier nie. Nachrichten gehen im EventSub-Format an die Plattform (gleiche Message-ID wie
 * bei EventSub, die Doppel-Erkennung greift also auch, falls beide Wege liefern).
 * Mit transport "irc" (Gabriels Bot, 30.10.2026: "soll irc und pubsub nutzen, nicht eventsub") liest die Verbindung
 * alle Channels mit und sendet auch selbst (say).
 */
const URL_IRC = "wss://irc-ws.chat.twitch.tv:443";
const JOIN_DELAY = 600; // Twitch: 20 JOINs je 10 s fuer normale Konten
const RECONNECT_MIN = 2000;
const RECONNECT_MAX = 60_000;
const PING_TIMEOUT = 6 * 60_000; // Twitch pingt etwa alle 5 Minuten
const SAY_INTERVAL = 1600; // Twitch: 20 Nachrichten je 30 s ohne Mod-Rechte
const SAME_MESSAGE_WINDOW = 30_000; // Twitch verwirft dieselbe Nachricht innerhalb von 30 s
const SAME_MESSAGE_SUFFIX = " \u{E0000}";

/** PRIVMSG-Zeile; gleicher Text wie zuletzt im Channel bekommt ein unsichtbares Zeichen, sonst verwirft Twitch ihn */
export const buildPrivmsg = (channel: string, text: string, replyTo: string | null, previous: string | null) => {
	const clean = text.replaceAll(/[\r\n]+/g, " ");
	const body = (previous === clean) ? `${clean}${SAME_MESSAGE_SUFFIX}` : clean;
	const tags = (replyTo) ? `@reply-parent-msg-id=${replyTo} ` : "";
	return { line: `${tags}PRIVMSG #${channel.toLowerCase()} :${body}`, text: clean };
};

export type IrcHandlers = {
	message: (event: ChatMessageEvent, firstMessage: boolean) => void;
	notice: (event: ChatNotificationEvent) => void;
};

/* ---------- Parser (rein, getestet) ---------- */

export type IrcLine = { tags: Record<string, string>; prefix: string | null; command: string; params: string[]; };

const unescapeTag = (value: string) => value.replaceAll(/\\(.)/g, (_match, char: string) => (
	(char === "s") ? " " : (char === ":") ? ";" : (char === "r") ? "\r" : (char === "n") ? "\n" : char
));

export const parseIrcLine = (line: string): IrcLine | null => {
	let rest = line.trim();
	if (!rest) {
		return null;
	}

	const tags: Record<string, string> = {};
	if (rest.startsWith("@")) {
		const end = rest.indexOf(" ");
		for (const pair of rest.slice(1, end).split(";")) {
			const index = pair.indexOf("=");
			tags[(index === -1) ? pair : pair.slice(0, index)] = (index === -1) ? "" : unescapeTag(pair.slice(index + 1));
		}
		rest = rest.slice(end + 1).trimStart();
	}

	let prefix: string | null = null;
	if (rest.startsWith(":")) {
		const end = rest.indexOf(" ");
		prefix = rest.slice(1, end);
		rest = rest.slice(end + 1).trimStart();
	}

	const params: string[] = [];
	while (rest) {
		if (rest.startsWith(":")) {
			params.push(rest.slice(1));
			break;
		}
		const end = rest.indexOf(" ");
		if (end === -1) {
			params.push(rest);
			break;
		}
		params.push(rest.slice(0, end));
		rest = rest.slice(end + 1).trimStart();
	}

	const command = params.shift() ?? "";
	return { tags, prefix, command, params };
};

export const parseBadges = (raw: string | undefined, info: string | undefined): TwitchBadge[] => {
	const infos = new Map((info ?? "").split(",").filter(Boolean).map(i => i.split("/") as [string, string]));
	return (raw ?? "").split(",").filter(Boolean).map((i) => {
		const [setId, id] = i.split("/");
		return { set_id: setId, id: id ?? "", info: infos.get(setId) ?? "" };
	});
};

/** PRIVMSG -> EventSub-Form von channel.chat.message (/me ohne die ACTION-Klammer, Typ "action") */
export const toChatMessageEvent = (line: IrcLine): ChatMessageEvent | null => {
	const { tags } = line;
	const channel = (line.params[0] ?? "").replace(/^#/, "");
	let text = line.params[1] ?? "";
	if (!tags["room-id"] || !tags["user-id"] || !tags.id || !channel) {
		return null;
	}

	const action = /^\u0001ACTION (.*)\u0001$/.exec(text);
	if (action) {
		text = action[1];
	}

	const login = (line.prefix ?? "").split("!")[0] || (tags["display-name"] ?? "").toLowerCase();
	return {
		broadcaster_user_id: tags["room-id"],
		broadcaster_user_login: channel,
		chatter_user_id: tags["user-id"],
		chatter_user_login: login,
		chatter_user_name: tags["display-name"] || login,
		message_id: tags.id,
		message: { text },
		message_type: (action) ? "action" : "text",
		badges: parseBadges(tags.badges, tags["badge-info"]),
		color: tags.color ?? "",
		reply: (tags["reply-parent-msg-id"]) ? { parent_message_id: tags["reply-parent-msg-id"] } : null,
		source_broadcaster_user_id: tags["source-room-id"] || null
	};
};

/** USERNOTICE (sub, resub, subgift, raid) -> EventSub-Form von channel.chat.notification */
export const toChatNotificationEvent = (line: IrcLine): ChatNotificationEvent | null => {
	const { tags } = line;
	const types: Record<string, string> = { sub: "sub", resub: "resub", subgift: "sub_gift", raid: "raid" };
	const type = types[tags["msg-id"] ?? ""];
	if (!type || !tags["room-id"]) {
		return null;
	}

	const months = Number(tags["msg-param-cumulative-months"] ?? tags["msg-param-months"] ?? 0) || undefined;
	return {
		broadcaster_user_id: tags["room-id"],
		chatter_user_id: tags["user-id"] ?? "",
		chatter_user_login: tags.login ?? "",
		chatter_user_name: tags["display-name"] || tags.login || "",
		notice_type: type,
		message: { text: line.params[1] ?? "" },
		sub: (type === "sub") ? { sub_tier: tags["msg-param-sub-plan"], duration_months: months } : null,
		resub: (type === "resub") ? { sub_tier: tags["msg-param-sub-plan"], cumulative_months: months } : null,
		sub_gift: (type === "sub_gift")
			? { sub_tier: tags["msg-param-sub-plan"], recipient_user_name: tags["msg-param-recipient-display-name"], recipient_user_login: tags["msg-param-recipient-user-name"] }
			: null,
		raid: (type === "raid")
			? { user_login: tags["msg-param-login"], user_name: tags["msg-param-displayName"], viewer_count: Number(tags["msg-param-viewerCount"] ?? 0) }
			: null,
		source_broadcaster_user_id: tags["source-room-id"] || null
	};
};

/* ---------- Verbindung ---------- */

class IrcReader {
	#socket: WebSocket | null = null;
	#handlers: IrcHandlers | null = null;
	#nick = "";
	readonly #wanted = new Set<string>();
	readonly #joined = new Set<string>();
	#joinQueue: string[] = [];
	#joinTimer: NodeJS.Timeout | null = null;
	#pingTimer: NodeJS.Timeout | null = null;
	#backoff = RECONNECT_MIN;
	#stopped = false;
	readonly #sayQueue: { channel: string; text: string; replyTo: string | null; }[] = [];
	#sayTimer: NodeJS.Timeout | null = null;
	readonly #lastSaid = new Map<string, { text: string; time: number; }>();

	start (nick: string, handlers: IrcHandlers) {
		this.#nick = nick.toLowerCase();
		this.#handlers = handlers;
		this.#stopped = false;
		void this.#connect();
	}

	/** Channel mitlesen (Login ohne #); doppelte Aufrufe sind harmlos */
	join (login: string) {
		const channel = login.toLowerCase();
		if (this.#wanted.has(channel)) {
			return;
		}
		this.#wanted.add(channel);
		this.#enqueue(channel);
	}

	part (login: string) {
		const channel = login.toLowerCase();
		this.#wanted.delete(channel);
		if (this.#joined.delete(channel)) {
			this.#send(`PART #${channel}`);
		}
	}

	/** Nachricht senden (nur transport "irc"), gedrosselt; ohne Verbindung wartet sie in der Schlange */
	say (login: string, text: string, replyTo: string | null = null) {
		this.#sayQueue.push({ channel: login.toLowerCase(), text, replyTo });
		this.#drainSay();
	}

	#drainSay () {
		if (this.#sayTimer || this.#socket?.readyState !== WebSocket.OPEN) {
			return;
		}
		const next = this.#sayQueue.shift();
		if (!next) {
			return;
		}

		const last = this.#lastSaid.get(next.channel);
		const previous = (last && Date.now() - last.time < SAME_MESSAGE_WINDOW) ? last.text : null;
		const { line, text } = buildPrivmsg(next.channel, next.text, next.replyTo, previous);
		this.#send(line);
		this.#lastSaid.set(next.channel, { text: (previous === text) ? "" : text, time: Date.now() });

		this.#sayTimer = setTimeout(() => {
			this.#sayTimer = null;
			this.#drainSay();
		}, SAY_INTERVAL);
	}

	status () {
		return { connected: this.#socket?.readyState === WebSocket.OPEN, wanted: this.#wanted.size, joined: this.#joined.size };
	}

	#send (line: string) {
		if (this.#socket?.readyState === WebSocket.OPEN) {
			this.#socket.send(line);
		}
	}

	#enqueue (channel: string) {
		if (!this.#joinQueue.includes(channel)) {
			this.#joinQueue.push(channel);
		}
		this.#drain();
	}

	#drain () {
		if (this.#joinTimer || this.#socket?.readyState !== WebSocket.OPEN) {
			return;
		}
		const next = this.#joinQueue.shift();
		if (!next) {
			return;
		}
		if (this.#wanted.has(next) && !this.#joined.has(next)) {
			this.#send(`JOIN #${next}`);
		}
		this.#joinTimer = setTimeout(() => {
			this.#joinTimer = null;
			this.#drain();
		}, JOIN_DELAY);
	}

	#resetPingTimer () {
		if (this.#pingTimer) {
			clearTimeout(this.#pingTimer);
		}
		// Kein PING mehr gesehen: Verbindung ist tot, neu aufbauen
		this.#pingTimer = setTimeout(() => this.#socket?.terminate(), PING_TIMEOUT);
	}

	async #connect () {
		const token = await getUserToken().catch((e: unknown) => {
			console.warn("[irc] Kein Token", e);
			return null;
		});
		if (!token) {
			this.#scheduleReconnect();
			return;
		}

		const socket = new WebSocket(URL_IRC);
		this.#socket = socket;
		socket.on("open", () => {
			socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
			socket.send(`PASS oauth:${token}`);
			socket.send(`NICK ${this.#nick}`);
			this.#resetPingTimer();
		});
		socket.on("message", (data) => {
			for (const raw of String(data).split("\r\n")) {
				this.#handleLine(raw);
			}
		});
		socket.on("close", () => {
			this.#joined.clear();
			if (this.#pingTimer) {
				clearTimeout(this.#pingTimer);
			}
			if (!this.#stopped) {
				console.warn(`[irc] Verbindung getrennt, neuer Versuch in ${this.#backoff / 1000} s`);
				this.#scheduleReconnect();
			}
		});
		socket.on("error", (e) => console.warn("[irc] Fehler", e.message));
	}

	#scheduleReconnect () {
		setTimeout(() => void this.#connect(), this.#backoff);
		this.#backoff = Math.min(this.#backoff * 2, RECONNECT_MAX);
	}

	#handleLine (raw: string) {
		const line = parseIrcLine(raw);
		if (!line) {
			return;
		}

		switch (line.command) {
			case "PING":
				this.#send(`PONG :${line.params[0] ?? "tmi.twitch.tv"}`);
				this.#resetPingTimer();
				return;
			case "001":
				this.#backoff = RECONNECT_MIN;
				console.log(`[irc] Verbunden als ${this.#nick}, ${this.#wanted.size} Channel(s) zum Mitlesen`);
				for (const channel of this.#wanted) {
					this.#enqueue(channel);
				}
				this.#drainSay();
				return;
			case "RECONNECT":
				this.#socket?.terminate();
				return;
			case "NOTICE":
				if (/Login authentication failed|Improperly formatted auth/i.test(line.params[1] ?? "")) {
					console.warn("[irc] Anmeldung abgelehnt", line.params[1]);
				}
				return;
			case "JOIN": {
				const user = (line.prefix ?? "").split("!")[0];
				if (user === this.#nick) {
					this.#joined.add((line.params[0] ?? "").replace(/^#/, ""));
				}
				return;
			}
			case "PRIVMSG": {
				const event = toChatMessageEvent(line);
				if (event) {
					this.#handlers?.message(event, line.tags["first-msg"] === "1");
				}
				return;
			}
			case "USERNOTICE": {
				const event = toChatNotificationEvent(line);
				if (event) {
					this.#handlers?.notice(event);
				}
				return;
			}
		}
	}

	stop () {
		this.#stopped = true;
		this.#socket?.close();
	}
}

export const ircReader = new IrcReader();
