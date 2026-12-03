import { SupiError } from "supi-core";

import type { TwitchPlatformConfig } from "../config.ts";
import { Platform } from "./template.ts";
import { Channel } from "../classes/channel.ts";
import { User } from "../classes/user.ts";
import { ircReader } from "../singletons/irc-reader.ts";
import { pubsub } from "../singletons/pubsub.ts";
import { EventSubSocket, subscriptionKey } from "./eventsub-ws.ts";
import type { FollowEvent } from "./twitch-utils.ts";
import {
	fetchModeratedChannels,
	isChatMessageEvent,
	stripReplyMention,
	toMessageData,
	toUsernotice,
	type ChatNotificationEvent
} from "./twitch-utils.ts";

const SENT_MESSAGE_TTL = 30_000;
// AlternateMessageModifier haengt dieses unsichtbare Zeichen an doppelte Nachrichten
const ALTERNATE_SUFFIX = / ?\u{E0000}$/u;

/**
 * Twitch-Plattform ohne Webhook: Chat und Usernotices (Sub/Resub/Gift/Raid) per IRC (lesen und senden), Stream-Status
 * und Mod-Ereignisse per PubSub, Follows per EventSub-WebSocket (nur Channels, die es brauchen).
 */
// Kanal-Hinweise, die als "channelState" an die Chat-Module gehen (wie DontAddThisBots NOTICE)
const CHANNEL_STATE_IDS: ReadonlySet<string> = new Set(["msg_banned", "msg_channel_suspended", "msg_rejected_mandatory", "msg_followersonly", "msg_subsonly", "msg_verified_email", "msg_requires_verified_phone_number"]);

export class TwitchPlatform extends Platform<TwitchPlatformConfig> {
	readonly #seenMessages = new Map<string, number>();
	// Eigene gesendete Nachrichten (Channel-ID + Text -> Zeitpunkt): der Bot laeuft als alexmoderat, darf also eigene
	// Nachrichten nicht pauschal ignorieren (sonst koennte alexmoderat keine Commands nutzen). IRC liefert beim Senden
	// keine Message-ID, deshalb wird der Text verglichen.
	readonly #sentMessages = new Map<string, number>();
	// Live-Channels (Twitch-IDs): beim Start per Helix geladen, danach ueber PubSub (stream-up/-down) gepflegt
	readonly #liveIds = new Set<string>();
	/** first-msg-Kennzeichen aus IRC je Message-ID */
	readonly #ircFirstMessage = new Map<string, boolean>();
	readonly #follows: EventSubSocket;

	constructor (config: TwitchPlatformConfig) {
		super(config);
		this.#follows = new EventSubSocket((_type, raw) => {
			const event = raw as FollowEvent;
			const channel = Channel.getBySpecificId(event.broadcaster_user_id, this);
			if (channel) {
				sb.ChatModule.dispatch("follow", {
					platform: this,
					channel,
					userId: event.user_id,
					userName: event.user_login,
					userDisplayName: event.user_name
				});
			}
		});
	}

	/**
	 * NOTICE wie bei DontAddThisBot (events/NOTICE.js): Kanal-Hinweise (gebannt, gesperrt, Nachricht abgelehnt) gehen als
	 * "channelState" an die Chat-Module; die Behandlung (Channel inaktiv setzen usw.) uebernimmt channel-suspension.
	 */
	#handleRoomNotice (login: string, messageId: string) {
		if (!CHANNEL_STATE_IDS.has(messageId)) {
			return;
		}

		const channel = Channel.get(login, this);
		if (channel) {
			sb.ChatModule.dispatch("channelState", { platform: this, channel, msgId: messageId, text: "" });
		}
	}

	/** CLEARCHAT auf den Bot: wie im Live-Bot nur als Warnung - Bann und Unban kommen aus PubSub (chatrooms-user-v1) */
	#handleSelfCleared (login: string, duration: number | null) {
		console.warn(`[irc] ${(duration === null) ? "Banned" : `Timed out for ${duration}s`} in ${login}: ${this.selfName}`);
	}

	/** Mod-Status folgt dem USERSTATE: Moderator <-> Write; VIP, Read und Inactive bleiben, der eigene Channel auch */
	async #handleUserstate (login: string, isMod: boolean) {
		const channel = Channel.get(login, this);
		if (!channel || !channel.Specific_ID || channel.Mode === "Inactive" || channel.Mode === "Read" || channel.Name === this.selfName) {
			return;
		}

		const wanted = (isMod) ? channel.Mode !== "Moderator" : channel.Mode === "Moderator";
		if (wanted && !isMod) {
			// Abstufen nur, wenn auch Twitch (Helix) den Bot dort nicht als Mod fuehrt - ein USERSTATE ohne Mod-Tag allein reicht nicht
			const mods = await fetchModeratedChannels(this.selfId).catch(() => null);
			if (!mods || mods.some(i => i.id === channel.Specific_ID)) {
				return;
			}
		}
		if (wanted) {
			console.log(`[userstate] #${channel.Name}: mod-Tag ${isMod}, Mode ${channel.Mode}`);
			const { setModerator } = await import("../singletons/channel-manager.ts");
			await setModerator(channel, isMod);
		}
	}

	async connect () {
		await this.#loadLiveChannels().catch((e: unknown) => console.warn("[twitch] Live-Status nicht ladbar", e));

		// Join-Reihenfolge: live zuerst, dann Moderator, dann der Rest
		ircReader.setPriority((login) => {
			const channel = Channel.get(login, this);
			return (!channel) ? 3 : (this.#liveIds.has(channel.Specific_ID ?? "")) ? 0 : (channel.Mode === "Moderator") ? 1 : 2;
		});

		void ircReader.start(this.selfName, {
			message: (event, firstMessage) => {
				this.#ircFirstMessage.set(event.message_id, firstMessage);
				void this.#handleChatMessage(event)
					.catch((e: unknown) => console.warn("[irc] Nachricht nicht verarbeitet", e))
					.finally(() => this.#ircFirstMessage.delete(event.message_id));
			},
			notice: event => this.#handleChatNotification(event),
			roomNotice: (login, id) => this.#handleRoomNotice(login, id),
			selfCleared: (login, duration) => this.#handleSelfCleared(login, duration),
			userstate: (login, isMod) => void this.#handleUserstate(login, isMod).catch((e: unknown) => console.warn("[userstate] Mode-Wechsel fehlgeschlagen", e))
		}).catch((e: unknown) => console.warn("[irc] Start fehlgeschlagen", e));

		pubsub.init(this);
		pubsub.subscribeSelf();
		// notify live / titlenotify: beobachtete Streamer (auch nicht gejointe) - crons/notify-resync holt Neue nach
		void sb.modules.notifications.subscribeAll().catch((e: unknown) => console.warn("[twitch] Notify-Abos fehlgeschlagen", e));
		for (const channel of Channel.getJoinableForPlatform(this)) {
			this.#attach(channel);
		}
	}

	/** IRC-Join, PubSub-Topics und (falls eingeschaltet) Follow-Abo eines Channels */
	#attach (channel: Channel) {
		ircReader.join(channel.Name);
		pubsub.subscribeChannel(channel);
		void this.subscribeFollows(channel);
	}

	isChannelLive (channel: Channel): Promise<boolean | null> {
		return Promise.resolve((channel.Specific_ID) ? this.#liveIds.has(channel.Specific_ID) : null);
	}

	/** Twitch-IDs der gerade live gemeldeten Channels (nur lesen) */
	get liveIds (): ReadonlySet<string> {
		return this.#liveIds;
	}

	async #loadLiveChannels () {
		const ids = Channel.getJoinableForPlatform(this).map(i => i.Specific_ID).filter((i): i is string => Boolean(i));
		this.#liveIds.clear();
		for (let i = 0; i < ids.length; i += 100) {
			const response = await core.Got.get("Helix")<{ data: { user_id: string; }[]; }>({
				url: "streams",
				searchParams: new URLSearchParams([...ids.slice(i, i + 100).map(id => ["user_id", id]), ["first", "100"]])
			});

			for (const stream of response.body.data ?? []) {
				this.#liveIds.add(stream.user_id);
			}
		}
	}

	/** Zustand der EventSub-WebSocket-Verbindung fuer Follows (fuer /health) */
	followStatus () {
		return this.#follows.status();
	}

	/** channel.follow nur fuer Channels mit Follow-Schutz oder Follow-Ansage (braucht Moderator-Rechte des Bots) */
	async subscribeFollows (channel: Channel) {
		if (!channel.Specific_ID) {
			return false;
		}
		else if ((await channel.getDataProperty("followProtection")) !== true && (await channel.getDataProperty("followMessage")) !== true) {
			return false;
		}

		this.#follows.add({ type: "channel.follow", version: "2", condition: { broadcaster_user_id: channel.Specific_ID, moderator_user_id: this.selfId } });
		return true;
	}

	async joinChannel (channel: Channel) {
		if (!channel.Specific_ID) {
			throw new SupiError({ message: "Channel has no Twitch ID", args: { channel: channel.Name } });
		}

		this.#attach(channel);
	}

	async leaveChannel (channel: Channel) {
		pubsub.unsubscribeChannel(channel);
		ircReader.part(channel.Name);
		if (channel.Specific_ID) {
			this.#follows.remove(subscriptionKey("channel.follow", channel.Specific_ID));
		}
	}

	async send (message: string, channel: Channel, options: { replyTo?: string | null; } = {}) {
		const text = Platform.trimMessage(message, this.Message_Limit);
		this.#rememberSent(channel, text);
		await ircReader.say(channel.Name, text, options.replyTo ?? null);
	}

	#rememberSent (channel: Channel, text: string, now = Date.now()) {
		for (const [key, time] of this.#sentMessages) {
			if (now - time > SENT_MESSAGE_TTL) {
				this.#sentMessages.delete(key);
			}
		}
		this.#sentMessages.set(`${channel.ID}:${text}`, now);
	}

	/** Kam diese Nachricht vom Bot selbst (gerade gesendet)? Dann einmal ignorieren */
	#isOwnEcho (channel: Channel, text: string) {
		return this.#sentMessages.delete(`${channel.ID}:${text.replace(ALTERNATE_SUFFIX, "")}`);
	}

	/** Senden an einen Channel per Broadcaster-ID, auch wenn er nicht in der Channel-Liste steht (z. B. Modlog-Channel) */
	async sendToBroadcaster (message: string, broadcasterId: string, options: { replyTo?: string | null; } = {}) {
		const channel = Channel.getBySpecificId(broadcasterId, this);
		if (!channel) {
			console.warn("[twitch] Senden ohne bekannten Channel nicht moeglich", { broadcasterId });
			return;
		}

		await this.send(message, channel, options);
	}

	/** Whisper ueber Helix (Scope user:manage:whispers) - fuer private Reminder u. a. */
	async pm (message: string, user: User) {
		if (!user.Twitch_ID) {
			console.warn("[twitch] Whisper ohne Twitch-ID nicht moeglich", { user: user.Name });
			return;
		}

		const response = await core.Got.get("Helix")({
			method: "POST",
			url: "whispers",
			searchParams: { from_user_id: this.selfId, to_user_id: user.Twitch_ID },
			json: { message: Platform.trimMessage(message, 500) },
			responseType: "text"
		});

		if (!response.ok) {
			console.warn("[twitch] Whisper fehlgeschlagen", { user: user.Name, statusCode: response.statusCode, body: response.body });
		}
	}

	isUserChannelOwner (channel: Channel, user: User) {
		return Boolean(channel.Specific_ID && user.Twitch_ID === channel.Specific_ID);
	}

	destroy () {
		this.#follows.stop();
		ircReader.stop();
	}

	/** Twitch liefert bei Wiederholungen dieselbe Message-ID; true = schon gesehen */
	#isDuplicate (messageId: string, now: number = Date.now()) {
		for (const [id, time] of this.#seenMessages) {
			if (now - time > this.config.dedupeWindow) {
				this.#seenMessages.delete(id);
			}
			else {
				break; // Map ist nach Einfuegezeit sortiert
			}
		}

		if (this.#seenMessages.has(messageId)) {
			return true;
		}

		this.#seenMessages.set(messageId, now);
		return false;
	}

	/** Live-Status aus PubSub (stream-up/-down); PubSub meldet teils mehrfach */
	setStreamState (broadcasterId: string, online: boolean) {
		if (online === this.#liveIds.has(broadcasterId)) {
			return;
		}
		if (online) {
			this.#liveIds.add(broadcasterId);
		}
		else {
			this.#liveIds.delete(broadcasterId);
		}

		const channel = Channel.getBySpecificId(broadcasterId, this);
		if (channel) {
			sb.ChatModule.dispatch((online) ? "online" : "offline", { platform: this, channel });
		}
	}

	/** Sub/Resub/Gift/Raid aus IRC (USERNOTICE) */
	#handleChatNotification (event: ChatNotificationEvent) {
		// Shared Chat: nur am Ursprung
		if (event.source_broadcaster_user_id && event.source_broadcaster_user_id !== event.broadcaster_user_id) {
			return;
		}

		const channel = Channel.getBySpecificId(event.broadcaster_user_id, this);
		const notice = toUsernotice(event);
		if (channel && notice) {
			sb.ChatModule.dispatch("usernotice", { platform: this, channel, ...notice });
		}
	}

	/** Erstnachricht: nur IRC liefert das first-msg-Kennzeichen */
	#isFirstMessage (input: { message_id: string; }) {
		return this.#ircFirstMessage.get(input.message_id) ?? false;
	}

	async #handleChatMessage (input: unknown) {
		if (!isChatMessageEvent(input)) {
			console.warn("[twitch] Unerwartetes Chat-Event", input);
			return;
		}

		// Shared Chat: dieselbe Nachricht kommt in allen beteiligten Channels an - nur am Ursprung verarbeiten
		if (input.source_broadcaster_user_id && input.source_broadcaster_user_id !== input.broadcaster_user_id) {
			return;
		}

		// Dieselbe Nachricht kann ueber mehrere IRC-Verbindungen doppelt ankommen
		if (this.#isDuplicate(`chat:${input.message_id}`)) {
			return;
		}

		const channel = Channel.getBySpecificId(input.broadcaster_user_id, this);
		if (!channel || channel.Mode === "Inactive") {
			return;
		}

		// Jede Nachricht des Bot-Kontos (gesendet oder von Hand getippt) wechselt die Farbe, wenn colorcycle an ist
		if (input.chatter_user_id === this.selfId) {
			void sb.modules.colorCycler.maybeCycle(this.selfId).catch((e: unknown) => console.warn("[color-cycler]", e));
		}

		// Vom Bot gerade selbst gesendet (Echo aus dem IRC-Chat)
		if (input.chatter_user_id === this.selfId && this.#isOwnEcho(channel, input.message?.text ?? "")) {
			return;
		}

		if (channel.Name !== input.broadcaster_user_login) {
			await channel.saveProperty("Name", input.broadcaster_user_login);
		}

		const user = await User.getOrCreate(input.chatter_user_login, { twitchId: input.chatter_user_id });
		const data = toMessageData(input);

		// Wie Supibot: Meta (letzte Nachricht, Zaehler) und Zeilen-Log vor der Command-Verarbeitung
		sb.modules.chatLogger.updateLastSeen({ channel, user, message: input.message?.text ?? "" });
		await sb.modules.chatLogger.push(input.message?.text ?? "", user, channel).catch((e: unknown) => console.warn("[chat-logger]", e));

		const message = stripReplyMention(input.message.text, Boolean(input.reply));

		// Wie Supibot: vor dem Command AFK-Rueckkehr und wartende Reminder pruefen - die Nachricht,
		// die gerade einen AFK-Status setzt, beendet ihn so nicht gleich wieder
		await Promise.all([
			sb.AwayFromKeyboard.checkActive(user, channel, data.displayName),
			sb.Reminder.checkActive(user, channel, data.displayName)
		]);

		const isCommand = await this.handleCommand({
			user,
			channel,
			message,
			platformSpecificData: data,
			replyTo: input.message_id
		});

		data.isFirstMessage = this.#isFirstMessage(input);

		sb.ChatModule.dispatch("message", {
			platform: this,
			channel,
			user,
			message,
			messageId: input.message_id,
			data,
			isCommand
		});
	}
}
