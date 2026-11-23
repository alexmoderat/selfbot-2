import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { SupiError } from "supi-core";

import type { TwitchPlatformConfig } from "../config.ts";
import { Platform } from "./template.ts";
import { Channel } from "../classes/channel.ts";
import { User } from "../classes/user.ts";
import { subscribeAll as subscribeNotifications } from "../singletons/notifications.ts";
import { pubsub } from "../singletons/pubsub.ts";
import { ircReader } from "../singletons/irc-reader.ts";
import * as chatterRegistry from "../singletons/chatter-registry.ts";
import * as firehose from "../singletons/catquery-firehose.ts";
import * as joinPoller from "../singletons/join-poller.ts";
import * as colorCycler from "../singletons/color-cycler.ts";
import { chatLogger } from "../singletons/chat-logger.ts";
import { recordWatchStreak } from "../singletons/channel-stats.ts";
import {
	EVENTSUB_HEADERS,
	createSubscription,
	deleteSubscription,
	fetchSubscriptions,
	filterRetryDue,
	findMissingSubscriptions,
	FORBIDDEN_SUBSCRIPTION_RETRY,
	subscriptionKey,
	type SubscriptionResult,
	getChannelSubscriptionDefinitions,
	getFollowSubscriptionDefinition,
	APP_SEND_RETRY,
	shouldSendAsApp,
	invalidateAppToken,
	invalidateUserToken,
	isChatMessageEvent,
	isEventSubTimestampFresh,
	stripReplyMention,
	toMessageData,
	toUsernotice,
	verifyEventSubSignature,
	type ChatNotificationEvent,
	type EventSubNotification,
	type FollowEvent,
	type StreamEvent
} from "./twitch-utils.ts";

const MAX_BODY_SIZE = 1_000_000;
const SENT_MESSAGE_MEMORY = 500;
// Drop-Codes von Helix chat/messages, die den Zustand des Channels betreffen (sb-v2: gleichnamige IRC-NOTICE-msg-ids)
const CHANNEL_STATE_DROP_CODES: ReadonlySet<string> = new Set([
	"msg_banned", "msg_channel_suspended", "msg_channel_restricted", "msg_suspended_channel"
]);

type SendResponse = {
	data?: { message_id: string; is_sent: boolean; drop_reason: { code: string; message: string; } | null; }[];
};

export class TwitchPlatform extends Platform<TwitchPlatformConfig> {
	#server: Server | null = null;
	readonly #seenMessages = new Map<string, number>();
	// IDs der eigenen gesendeten Nachrichten: der Bot laeuft als alexmoderat, darf also eigene
	// Nachrichten nicht pauschal ignorieren (sonst koennte alexmoderat keine Commands nutzen).
	readonly #sentMessages = new Set<string>();
	/** Broadcaster-ID -> bis wann per User- statt App-Token gesendet wird (kein Bot-Badge moeglich) */
	readonly #appSendBlocked = new Map<string, number>();
	// Live-Channels (Twitch-IDs): beim Start per Helix geladen, danach ueber stream.online/offline gepflegt
	readonly #liveIds = new Set<string>();
	/** Channels ohne channel.chat.message-Abo (Bot kein Mod, 403) - die liest ircReader mit */
	readonly #ircChannels = new Set<number>();
	/** subscriptionKey -> bis wann ein mit 403 abgelehntes Abo nicht erneut versucht wird */
	readonly #forbiddenSubs = new Map<string, number>();
	/** first-msg-Kennzeichen aus IRC je Message-ID (EventSub kennt es nicht) */
	readonly #ircFirstMessage = new Map<string, boolean>();

	constructor (config: TwitchPlatformConfig) {
		super(config);
	}

	get callbackUrl () {
		if (!this.config.webhook) {
			throw new SupiError({ message: "No EventSub webhook configured (transport \"irc\")" });
		}
		return this.config.webhook.publicUrl;
	}

	/** transport "irc": kein EventSub, Chat ueber IRC, Stream-Status ueber PubSub */
	get usesIrc () {
		return this.config.transport === "irc";
	}

	static get secret () {
		const secret = process.env.TWITCH_EVENTSUB_SECRET;
		if (!secret || secret.length < 10 || secret.length > 100) {
			throw new SupiError({ message: "TWITCH_EVENTSUB_SECRET must be 10-100 characters" });
		}

		return secret;
	}

	async connect () {
		if (this.usesIrc) {
			for (const channel of Channel.getJoinableForPlatform(this)) {
				this.#readViaIrc(channel);
			}
			console.log(`[twitch] ${this.#ircChannels.size} Channel(s) per IRC (transport "irc", kein EventSub)`);
		}
		else {
			await this.#startWebhookServer();
			await this.syncSubscriptions();
		}
		await this.#loadLiveChannels().catch((e: unknown) => console.warn("[twitch] Live-Status nicht ladbar", e));

		// Hermes (PubSub-Ersatz) fuer Mod-Actions, AutoMod, Low-Trust, Raids, ... - wie sb-v2
		pubsub.init(this);
		for (const channel of Channel.getJoinableForPlatform(this)) {
			pubsub.subscribeChannel(channel);
		}
		pubsub.subscribeSelf();
		// notify live / titlenotify: beobachtete Streamer (auch nicht gejointe) - crons/notify-resync holt Neue nach
		void subscribeNotifications().catch((e: unknown) => console.warn("[twitch] Notify-Abos fehlgeschlagen", e));

		// Erstnachricht-Flag aus dem CatQuery-Firehose (Rueckfall: chatter-registry), dazu Mod-Jubilaeen/Meilensteine.
		// CATQUERY_FIREHOSE=0: CatQuery laesst nur wenige Verbindungen je IP zu ("Connection limit exceeded", 23.10.2026) -
		// solange sb-v2 und autojoin-bot auf demselben Server laufen, haben die Vorrang
		if (process.env.CATQUERY_FIREHOSE !== "0") {
			firehose.start(
				(roomId) => {
					const channel = Channel.getBySpecificId(roomId, this);
					return Boolean(channel && channel.Mode !== "Inactive");
				},
				(notice) => {
					const channel = Channel.getBySpecificId(notice.roomId, this);
					if (!channel) {
						return;
					}

					sb.ChatModule.dispatch("usernotice", {
						platform: this,
						channel,
						msgId: notice.msgId,
						userId: String(notice.tags["user-id"] ?? ""),
						userName: String(notice.tags.login ?? "").toLowerCase(),
						tags: notice.tags,
						text: notice.text
					});
				},
				// Watch-Streaks aus allen Channels, nicht nur den eigenen (wie sb-v2)
				(notice) => {
					const value = Number.parseInt(String(notice.tags["msg-param-value"] ?? ""), 10);
					const userId = String(notice.tags["user-id"] ?? "");
					const login = String(notice.tags.login ?? "");
					if (!notice.roomId || !userId || !login || !notice.channel || !Number.isFinite(value)) {
						return;
					}

					void recordWatchStreak({ channelId: notice.roomId, channel: notice.channel, userId, login, value })
						.catch((e: unknown) => console.warn("[watch-streak] Speichern fehlgeschlagen", e));
				}
			);
		}
		joinPoller.start(this);
	}

	isChannelLive (channel: Channel): Promise<boolean | null> {
		return Promise.resolve((channel.Specific_ID) ? this.#liveIds.has(channel.Specific_ID) : null);
	}

	/** Twitch-IDs der gerade live gemeldeten Channels (nur lesen, z. B. fuer live() im eval) */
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

	/** Legt fehlende Abos fuer alle aktiven Channels an */
	async syncSubscriptions () {
		if (this.usesIrc) {
			return;
		}
		const existing = await fetchSubscriptions();
		const channels = Channel.getJoinableForPlatform(this).filter(i => i.Specific_ID);

		let created = 0;
		for (const channel of channels) {
			const wanted = getChannelSubscriptionDefinitions(channel.Specific_ID as string, this.selfId);
			const missing = findMissingSubscriptions(wanted, existing, this.callbackUrl);
			for (const sub of missing) {
				// mit 403 abgelehnt, Rueckversuch noch nicht faellig - der Chat laeuft seit dem 403 ueber IRC
				if (filterRetryDue([sub], this.#forbiddenSubs).length === 0) {
					continue;
				}

				const result = await this.#subscribe(sub);
				if (result === "ok") {
					created++;
				}
				else if (sub.type === "channel.chat.message") {
					this.#readViaIrc(channel);
				}
			}
		}

		for (const channel of channels) {
			// channel.follow fuer Follow-Schutz und Follow-Ansage (followmessage)
			if ((await channel.getDataProperty("followProtection")) !== true && (await channel.getDataProperty("followMessage")) !== true) {
				continue;
			}

			const sub = getFollowSubscriptionDefinition(channel.Specific_ID as string, this.selfId);
			if (filterRetryDue(findMissingSubscriptions([sub], existing, this.callbackUrl), this.#forbiddenSubs).length > 0) {
				if ((await this.#subscribe(sub)) === "ok") {
					created++;
				}
			}
		}

		console.log(`[twitch] ${channels.length} Channel(s), ${created} neue EventSub-Abos${(this.#ircChannels.size > 0) ? `, ${this.#ircChannels.size} per IRC mitgelesen` : ""}`);
	}

	/** channel.follow abonnieren (Follow-Schutz oder Follow-Ansage eingeschaltet) - 409 "existiert schon" zaehlt als Erfolg */
	async subscribeFollows (channel: Channel) {
		if (!channel.Specific_ID || this.usesIrc) {
			return false;
		}

		const sub = getFollowSubscriptionDefinition(channel.Specific_ID, this.selfId);
		return (await this.#subscribe(sub)) === "ok";
	}

	/** Abo anlegen und 403 fuer FORBIDDEN_SUBSCRIPTION_RETRY merken (siehe syncSubscriptions) */
	async #subscribe (sub: { type: string; version: string; condition: Record<string, string>; }): Promise<SubscriptionResult> {
		const result = await createSubscription(sub.type, sub.version, sub.condition, this.callbackUrl, TwitchPlatform.secret);
		const key = subscriptionKey(sub);
		if (result === "forbidden") {
			this.#forbiddenSubs.set(key, Date.now() + FORBIDDEN_SUBSCRIPTION_RETRY);
		}
		else if (result === "ok") {
			this.#forbiddenSubs.delete(key);
		}

		return result;
	}

	async joinChannel (channel: Channel) {
		if (!channel.Specific_ID) {
			throw new SupiError({ message: "Channel has no Twitch ID", args: { channel: channel.Name } });
		}

		if (this.usesIrc) {
			this.#readViaIrc(channel);
			pubsub.subscribeChannel(channel);
			return;
		}

		for (const sub of getChannelSubscriptionDefinitions(channel.Specific_ID, this.selfId)) {
			const result = await this.#subscribe(sub);
			if (result !== "ok" && sub.type === "channel.chat.message") {
				this.#readViaIrc(channel);
			}
		}

		pubsub.subscribeChannel(channel);
	}

	/** Abos eines Channels abbauen (EventSub fuer unseren Callback, PubSub) - nach part oder Sperre */
	/**
	 * Ohne Chat-Abo (Twitch: 403 ohne Mod-Rechte oder channel:bot) per IRC mitlesen, wie sb-v2 - nur lesen,
	 * gesendet wird weiter ueber Helix (alexmoderat, 24.10.2026)
	 */
	#readViaIrc (channel: Channel) {
		if (this.#ircChannels.size === 0) {
			ircReader.start(this.selfName, {
				message: (event, firstMessage) => {
					this.#ircFirstMessage.set(event.message_id, firstMessage);
					void this.#handleChatMessage(event)
						.catch((e: unknown) => console.warn("[irc] Nachricht nicht verarbeitet", e))
						.finally(() => this.#ircFirstMessage.delete(event.message_id));
				},
				notice: event => this.#handleChatNotification(event)
			});
		}
		this.#ircChannels.add(channel.ID);
		ircReader.join(channel.Name);
	}

	async leaveChannel (channel: Channel) {
		pubsub.unsubscribeChannel(channel);
		if (this.#ircChannels.delete(channel.ID)) {
			ircReader.part(channel.Name);
		}
		if (!channel.Specific_ID || this.usesIrc) {
			return;
		}

		const existing = await fetchSubscriptions();
		const own = existing.filter(i => (
			i.transport.callback === this.callbackUrl
			&& (i.condition.broadcaster_user_id === channel.Specific_ID)
		));
		for (const sub of own) {
			await deleteSubscription(sub.id);
		}
	}

	async send (message: string, channel: Channel, options: { replyTo?: string | null; } = {}) {
		if (!channel.Specific_ID) {
			throw new SupiError({ message: "Channel has no Twitch ID", args: { channel: channel.Name } });
		}

		await this.sendToBroadcaster(message, channel.Specific_ID, options);
	}

	/** Senden per Broadcaster-ID, auch in Channels, die der Bot nicht gejoint hat (z. B. Modlog-Channel) */
	async sendToBroadcaster (message: string, broadcasterId: string, options: { replyTo?: string | null; } = {}) {
		const ircChannel = (this.usesIrc) ? Channel.getBySpecificId(broadcasterId, this) : null;
		if (ircChannel) {
			ircReader.say(ircChannel.Name, Platform.trimMessage(message, this.Message_Limit), options.replyTo ?? null);
			return;
		}

		const json = {
			broadcaster_id: broadcasterId,
			sender_id: this.selfId,
			message: Platform.trimMessage(message, this.Message_Limit),
			...(options.replyTo ? { reply_parent_message_id: options.replyTo } : {})
		};

		let response = null;
		if (shouldSendAsApp(this.#appSendBlocked, broadcasterId)) {
			response = await core.Got.get("HelixApp")<SendResponse>({ method: "POST", url: "chat/messages", json });
			if (response.statusCode === 401) {
				await invalidateAppToken();
				response = await core.Got.get("HelixApp")<SendResponse>({ method: "POST", url: "chat/messages", json });
			}
			if (response.statusCode === 401 || response.statusCode === 403) {
				this.#appSendBlocked.set(broadcasterId, Date.now() + APP_SEND_RETRY);
				response = null;
			}
		}

		if (!response) {
			response = await core.Got.get("Helix")<SendResponse>({ method: "POST", url: "chat/messages", json });
			if (response.statusCode === 401) {
				await invalidateUserToken();
				response = await core.Got.get("Helix")<SendResponse>({ method: "POST", url: "chat/messages", json });
			}
		}

		const result = response.body.data?.[0];
		if (!response.ok || !result) {
			console.warn("[twitch] Senden fehlgeschlagen", { broadcasterId, statusCode: response.statusCode, body: response.body });
			return;
		}

		this.#rememberSent(result.message_id);
		if (!result.is_sent) {
			console.warn("[twitch] Nachricht verworfen", { broadcasterId, reason: result.drop_reason });

			const code = result.drop_reason?.code ?? "";
			const channel = Channel.getBySpecificId(broadcasterId, this);
			if (channel && CHANNEL_STATE_DROP_CODES.has(code)) {
				sb.ChatModule.dispatch("channelState", { platform: this, channel, msgId: code, text: result.drop_reason?.message ?? "" });
			}
		}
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
		this.#server?.close();
		this.#server = null;
	}

	#rememberSent (messageId: string) {
		this.#sentMessages.add(messageId);
		if (this.#sentMessages.size > SENT_MESSAGE_MEMORY) {
			const oldest = this.#sentMessages.values().next().value;
			if (oldest) {
				this.#sentMessages.delete(oldest);
			}
		}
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

	async #startWebhookServer () {
		const { port } = this.config.webhook as { port: number; };
		this.#server = createServer((req, res) => {
			this.#handleRequest(req, res).catch((e: unknown) => {
				console.error("[twitch] Webhook-Fehler", e);
				if (!res.headersSent) {
					res.writeHead(500).end();
				}
			});
		});

		await new Promise<void>((resolve, reject) => {
			this.#server?.once("error", reject);
			// Nur lokal, nginx leitet von aussen weiter
			this.#server?.listen(port, "127.0.0.1", () => resolve());
		});

		console.log(`[twitch] EventSub-Webhook lauscht auf 127.0.0.1:${port}`);
	}

	async #handleRequest (req: IncomingMessage, res: ServerResponse) {
		if (req.method !== "POST") {
			res.writeHead(405).end();
			return;
		}

		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of req) {
			size += (chunk as Buffer).length;
			if (size > MAX_BODY_SIZE) {
				res.writeHead(413).end();
				return;
			}

			chunks.push(chunk as Buffer);
		}

		const rawBody = Buffer.concat(chunks).toString("utf8");
		const header = (name: string) => {
			const value = req.headers[name];
			return (typeof value === "string") ? value : "";
		};

		const messageId = header(EVENTSUB_HEADERS.id);
		const timestamp = header(EVENTSUB_HEADERS.timestamp);
		const signature = header(EVENTSUB_HEADERS.signature);
		if (!messageId || !verifyEventSubSignature(TwitchPlatform.secret, messageId, timestamp, rawBody, signature)) {
			res.writeHead(403).end();
			return;
		}
		else if (!isEventSubTimestampFresh(timestamp)) {
			res.writeHead(204).end();
			return;
		}

		const body = JSON.parse(rawBody) as EventSubNotification & { challenge?: string; };
		const type = header(EVENTSUB_HEADERS.type);

		if (type === "webhook_callback_verification") {
			res.writeHead(200, { "Content-Type": "text/plain" }).end(body.challenge ?? "");
			return;
		}

		// Sofort bestaetigen, Twitch wartet sonst und wiederholt
		res.writeHead(204).end();

		if (type === "revocation") {
			console.warn("[twitch] EventSub-Abo widerrufen", body.subscription);

			// user_removed = Broadcaster gesperrt/geloescht (sb-v2: NOTICE msg_channel_suspended beim Join-Versuch)
			const subscription = body.subscription as EventSubNotification["subscription"] & { status?: string; };
			const channel = Channel.getBySpecificId(subscription.condition.broadcaster_user_id ?? "", this);
			if (channel && subscription.status === "user_removed") {
				sb.ChatModule.dispatch("channelState", { platform: this, channel, msgId: "msg_channel_suspended", text: subscription.type });
			}
			return;
		}
		else if (type !== "notification" || this.#isDuplicate(messageId)) {
			return;
		}

		await this.#handleNotification(body);
	}

	async #handleNotification (body: EventSubNotification) {
		const subscriptionType = body.subscription.type;
		if (subscriptionType === "channel.chat.message") {
			await this.#handleChatMessage(body.event);
		}
		else if (subscriptionType === "channel.chat.notification") {
			this.#handleChatNotification(body.event as ChatNotificationEvent);
		}
		else if (subscriptionType === "channel.follow") {
			const event = body.event as FollowEvent;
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
		}
		else if (subscriptionType === "stream.online" || subscriptionType === "stream.offline") {
			const event = body.event as StreamEvent;
			this.setStreamState(event.broadcaster_user_id, subscriptionType === "stream.online");
		}
	}

	/** Live-Status aus stream.online/offline (EventSub) oder stream-up/-down (PubSub, transport "irc") */
	setStreamState (broadcasterId: string, online: boolean) {
		// PubSub meldet stream-up/-down teils mehrfach
		if (this.usesIrc && online === this.#liveIds.has(broadcasterId)) {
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

	/** Sub/Resub/Gift/Raid aus EventSub oder IRC (USERNOTICE) */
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

	/**
	 * Erstnachricht wie sb-v2s eventsub.ts _handleMessage: eigene Ableitung laeuft immer mit (haelt Channel_Chatter
	 * aktuell, Rueckfall), das echte first-msg-Flag liefert der CatQuery-Firehose ueber die Nachrichten-ID.
	 */
	async #isFirstMessage (channel: Channel, input: { chatter_user_id: string; message_id: string; }) {
		const derived = (chatterRegistry.isKnown(channel.ID, input.chatter_user_id))
			? false
			: await chatterRegistry.firstSeen(channel.ID, input.chatter_user_id);

		// IRC liefert das echte first-msg-Kennzeichen gleich mit
		const fromIrc = this.#ircFirstMessage.get(input.message_id);
		if (fromIrc !== undefined) {
			return fromIrc;
		}

		const real = await firehose.waitFirst(channel.Name, input.message_id);
		return real ?? derived;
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

		// Dieselbe Chat-Nachricht ueber EventSub und IRC (Channel bekam Mod-Rechte, IRC liest noch mit) nur einmal
		if (this.#isDuplicate(`chat:${input.message_id}`)) {
			return;
		}

		// Wie sb-v2: jede Nachricht des Bot-Kontos (gesendet oder von Hand getippt) wechselt die Farbe, wenn colorcycle an ist
		if (input.chatter_user_id === this.selfId) {
			void colorCycler.maybeCycle(this.selfId).catch((e: unknown) => console.warn("[color-cycler]", e));
		}

		if (this.#sentMessages.has(input.message_id)) {
			return;
		}

		const channel = Channel.getBySpecificId(input.broadcaster_user_id, this);
		if (!channel || channel.Mode === "Inactive") {
			return;
		}

		if (channel.Name !== input.broadcaster_user_login) {
			await channel.saveProperty("Name", input.broadcaster_user_login);
		}

		const user = await User.getOrCreate(input.chatter_user_login, { twitchId: input.chatter_user_id });
		const data = toMessageData(input);

		// Wie Supibot: Meta (letzte Nachricht, Zaehler) und Zeilen-Log vor der Command-Verarbeitung
		chatLogger.updateLastSeen({ channel, user, message: input.message.text });
		await chatLogger.push(input.message.text, user, channel).catch((e: unknown) => console.warn("[chat-logger]", e));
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

		// Erst nach dem Command: das Warten auf den Firehose (bis 500 ms) soll Antworten nicht verzoegern
		data.isFirstMessage = await this.#isFirstMessage(channel, input);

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
