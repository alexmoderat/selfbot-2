import { createHmac, timingSafeEqual } from "node:crypto";
import { SupiError } from "supi-core";

// Twitch-Hilfsfunktionen wie Supibots platforms/twitch-utils.ts:
// Tokens, EventSub-Webhook-Pruefung und Abo-Verwaltung.

export type TwitchBadge = { set_id: string; id: string; info: string; };
export type TwitchMessageData = {
	messageId: string;
	/** Anzeigename mit Gross-/Kleinschreibung (chatter_user_name) */
	displayName: string;
	badges: TwitchBadge[];
	color: string | null;
	replyParentMessageId: string | null;
	messageType: string;
	/** Allererste Nachricht des Accounts im Channel (CatQuery-Firehose, sonst eigene Ableitung) */
	isFirstMessage: boolean;
};

/* ---------- Tokens ---------- */

const APP_TOKEN_KEY = "selfbot-twitch-app-token";
const USER_TOKEN_KEY = "selfbot-twitch-user-token";
const REFRESH_TOKEN_KEY = "selfbot-twitch-refresh-token";

type TokenResponse = {
	access_token: string;
	refresh_token?: string;
	expires_in: number;
};
type StoredRefreshToken = {
	/** Der Refresh-Token aus .env, aus dem dieser Stand entstanden ist */
	source: string;
	current: string;
};

const requireEnv = (name: "TWITCH_CLIENT_ID" | "TWITCH_CLIENT_SECRET" | "TWITCH_REFRESH_TOKEN"): string => {
	const value = process.env[name];
	if (!value) {
		throw new SupiError({ message: `Missing env value ${name}` });
	}

	return value;
};

const requestToken = async (params: Record<string, string>): Promise<TokenResponse> => {
	const response = await core.Got.get("Global")<TokenResponse>({
		method: "POST",
		url: "https://id.twitch.tv/oauth2/token",
		searchParams: {
			client_id: requireEnv("TWITCH_CLIENT_ID"),
			client_secret: requireEnv("TWITCH_CLIENT_SECRET"),
			...params
		}
	});

	if (!response.ok) {
		throw new SupiError({
			message: "Twitch token request failed",
			args: { statusCode: response.statusCode, grant: params.grant_type }
		});
	}

	return response.body;
};

let appTokenPromise: Promise<string> | null = null;
export const getAppToken = async (): Promise<string> => {
	const cached = await core.Cache.getByPrefix(APP_TOKEN_KEY) as string | null;
	if (cached) {
		return cached;
	}

	appTokenPromise ??= (async () => {
		const body = await requestToken({ grant_type: "client_credentials" });
		await core.Cache.setByPrefix(APP_TOKEN_KEY, body.access_token, {
			expiry: Math.max(60, body.expires_in - 300) * 1000
		});
		return body.access_token;
	})().finally(() => { appTokenPromise = null; });

	return await appTokenPromise;
};

/**
 * Supibot-Falle vermieden: Supibot bevorzugt einen in Redis gespeicherten Refresh-Token fuer immer,
 * neue Werte in .env werden dann ignoriert (bekannt aus dem alten Fork). Hier merkt sich Redis, aus
 * welchem .env-Token der Stand stammt - aendert sich .env (neue Scopes), gewinnt .env.
 */
export const resolveRefreshToken = (envToken: string, stored: StoredRefreshToken | null): string => (
	(stored && stored.source === envToken) ? stored.current : envToken
);

let userTokenPromise: Promise<string> | null = null;
export const getUserToken = async (): Promise<string> => {
	const cached = await core.Cache.getByPrefix(USER_TOKEN_KEY) as string | null;
	if (cached) {
		return cached;
	}

	userTokenPromise ??= (async () => {
		const envToken = requireEnv("TWITCH_REFRESH_TOKEN");
		const stored = await core.Cache.getByPrefix(REFRESH_TOKEN_KEY) as StoredRefreshToken | null;
		const refreshToken = resolveRefreshToken(envToken, stored);

		const body = await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken });
		if (body.refresh_token && body.refresh_token !== refreshToken) {
			await core.Cache.setByPrefix(REFRESH_TOKEN_KEY, { source: envToken, current: body.refresh_token });
		}

		await core.Cache.setByPrefix(USER_TOKEN_KEY, body.access_token, {
			expiry: Math.max(60, body.expires_in - 300) * 1000
		});
		return body.access_token;
	})().finally(() => { userTokenPromise = null; });

	return await userTokenPromise;
};

/**
 * Neuer Refresh-Token des Bot-Kontos aus /bot-auth (Block 9): gilt, solange TWITCH_REFRESH_TOKEN in .env gleich bleibt
 * (resolveRefreshToken), der alte Access-Token wird verworfen
 */
export const storeBotRefreshToken = async (refreshToken: string) => {
	await core.Cache.setByPrefix(REFRESH_TOKEN_KEY, { source: requireEnv("TWITCH_REFRESH_TOKEN"), current: refreshToken });
	await core.Cache.setByPrefix(USER_TOKEN_KEY, null, { expiry: 1 });
};

/** Nach 401 von Helix: Token verwerfen, beim naechsten Aufruf wird neu geholt */
export const invalidateUserToken = async () => {
	await core.Cache.setByPrefix(USER_TOKEN_KEY, null, { expiry: 1 });
};

export const invalidateAppToken = async () => {
	await core.Cache.setByPrefix(APP_TOKEN_KEY, null, { expiry: 1 });
};

/**
 * Bot-Badge (wie Supibot): chat/messages mit App-Token, Account hat user:bot erlaubt. Twitch nimmt das nur an, wenn
 * der Account im Channel Mod ist oder der Broadcaster channel:bot erlaubt hat - sonst 403, dann per User-Token
 * (ohne Badge). Channels, in denen der App-Weg scheiterte, eine Stunde direkt per User-Token.
 */
export const APP_SEND_RETRY = 60 * 60_000;
export const shouldSendAsApp = (appBlocked: ReadonlyMap<string, number>, broadcasterId: string, now = Date.now()) => (
	(appBlocked.get(broadcasterId) ?? 0) <= now
);

/* ---------- EventSub-Webhook ---------- */

export const EVENTSUB_HEADERS = {
	id: "twitch-eventsub-message-id",
	timestamp: "twitch-eventsub-message-timestamp",
	signature: "twitch-eventsub-message-signature",
	type: "twitch-eventsub-message-type",
	subscriptionType: "twitch-eventsub-subscription-type"
} as const;

/** Twitch-Vorgabe: HMAC-SHA256 ueber id + timestamp + body, Vergleich in konstanter Zeit */
export const verifyEventSubSignature = (secret: string, messageId: string, timestamp: string, rawBody: string, signature: string): boolean => {
	const expected = `sha256=${createHmac("sha256", secret).update(messageId + timestamp + rawBody).digest("hex")}`;
	const a = Buffer.from(expected);
	const b = Buffer.from(signature);
	return a.length === b.length && timingSafeEqual(a, b);
};

/** Nachrichten aelter als 10 Minuten verwerfen (Replay-Schutz laut Twitch-Doku) */
export const isEventSubTimestampFresh = (timestamp: string, now: number = Date.now()): boolean => {
	const time = Date.parse(timestamp);
	return Number.isFinite(time) && Math.abs(now - time) <= 10 * 60_000;
};

export type ChatMessageEvent = {
	broadcaster_user_id: string;
	broadcaster_user_login: string;
	chatter_user_id: string;
	chatter_user_login: string;
	chatter_user_name: string;
	message_id: string;
	message: { text: string; };
	message_type: string;
	badges: TwitchBadge[];
	color: string;
	reply: { parent_message_id: string; } | null;
	source_broadcaster_user_id?: string | null;
};
export type StreamEvent = {
	broadcaster_user_id: string;
	broadcaster_user_login: string;
};

export type ChatNotificationEvent = {
	broadcaster_user_id: string;
	chatter_user_id: string;
	chatter_user_login: string;
	chatter_user_name: string;
	notice_type: string;
	message?: { text?: string; } | null;
	sub?: { sub_tier?: string; duration_months?: number; } | null;
	resub?: { sub_tier?: string; cumulative_months?: number; duration_months?: number; } | null;
	sub_gift?: { sub_tier?: string; recipient_user_name?: string; recipient_user_login?: string; } | null;
	raid?: { user_login?: string; user_name?: string; viewer_count?: number; } | null;
	source_broadcaster_user_id?: string | null;
};
export type FollowEvent = {
	broadcaster_user_id: string;
	user_id: string;
	user_login: string;
	user_name: string;
};

export type EventSubNotification = {
	subscription: { id: string; type: string; version: string; condition: Record<string, string>; };
	event: unknown;
};

export const isChatMessageEvent = (input: unknown): input is ChatMessageEvent => {
	if (!input || typeof input !== "object") {
		return false;
	}

	const event = input as Partial<ChatMessageEvent>;
	return typeof event.message_id === "string"
		&& typeof event.chatter_user_login === "string"
		&& typeof event.broadcaster_user_id === "string"
		&& typeof event.message?.text === "string";
};

export const toMessageData = (event: ChatMessageEvent): TwitchMessageData => ({
	messageId: event.message_id,
	displayName: event.chatter_user_name || event.chatter_user_login,
	badges: event.badges,
	color: event.color || null,
	replyParentMessageId: event.reply?.parent_message_id ?? null,
	messageType: event.message_type,
	isFirstMessage: false
});

/**
 * channel.chat.notification -> Usernotice im IRC-Format wie sb-v2s eventsub.ts _handleNotification,
 * damit sub-announce, raid-shoutout und die Raid-Aussetzung in duplicate-spam/raid-protection gleich lesen.
 * Nur die vier Typen, die dort gebraucht werden; alles andere -> null.
 */
export const toUsernotice = (event: ChatNotificationEvent) => {
	const tags: Record<string, unknown> = {
		login: event.chatter_user_login,
		"display-name": event.chatter_user_name,
		"user-id": event.chatter_user_id
	};

	let msgId: string;
	const type = String(event.notice_type ?? "");
	if (type === "sub") {
		msgId = "sub";
		tags["msg-param-sub-plan"] = event.sub?.sub_tier;
		tags["msg-param-cumulative-months"] = event.sub?.duration_months;
	}
	else if (type === "resub") {
		msgId = "resub";
		tags["msg-param-sub-plan"] = event.resub?.sub_tier;
		tags["msg-param-cumulative-months"] = event.resub?.cumulative_months ?? event.resub?.duration_months;
	}
	else if (type === "sub_gift") {
		msgId = "subgift";
		tags["msg-param-recipient-display-name"] = event.sub_gift?.recipient_user_name;
		tags["msg-param-recipient-user-name"] = event.sub_gift?.recipient_user_login;
		tags["msg-param-sub-plan"] = event.sub_gift?.sub_tier;
	}
	else if (type === "raid") {
		msgId = "raid";
		tags["msg-param-login"] = event.raid?.user_login;
		tags["msg-param-displayName"] = event.raid?.user_name;
		tags["msg-param-viewerCount"] = String(event.raid?.viewer_count ?? "");
	}
	else {
		return null;
	}

	return {
		msgId,
		userId: event.chatter_user_id,
		userName: event.chatter_user_login,
		tags,
		text: event.message?.text ?? ""
	};
};

/**
 * Bei Antworten auf eine Nachricht stellt Twitch "@name " vor den Text, in EventSub aber ohne
 * Kennzeichnung im Text selbst - fuer die Command-Erkennung wird das fuehrende "@parent" entfernt.
 */
export const stripReplyMention = (text: string, isReply: boolean): string => (
	(isReply) ? text.replace(/^@\S+\s+/, "") : text
);

/* ---------- EventSub-Abos ---------- */

export type SubscriptionData = {
	id: string;
	status: string;
	type: string;
	version: string;
	condition: Record<string, string>;
	transport: { method: string; callback?: string; };
};

export const fetchSubscriptions = async (): Promise<SubscriptionData[]> => {
	const result: SubscriptionData[] = [];
	let cursor: string | undefined;
	do {
		const response = await core.Got.get("HelixApp")<{ data: SubscriptionData[]; pagination?: { cursor?: string; }; }>({
			url: "eventsub/subscriptions",
			searchParams: (cursor) ? { after: cursor } : {}
		});

		if (!response.ok) {
			throw new SupiError({ message: "Could not fetch EventSub subscriptions", args: { statusCode: response.statusCode } });
		}

		result.push(...response.body.data);
		cursor = response.body.pagination?.cursor;
	} while (cursor);

	return result;
};

/** "forbidden" = 403: Bot nicht Mod / kein channel:bot - bringt erst nach einer Rechte-Aenderung etwas */
export type SubscriptionResult = "ok" | "forbidden" | "failed";

export const createSubscription = async (
	type: string,
	version: string,
	condition: Record<string, string>,
	callback: string,
	secret: string
): Promise<SubscriptionResult> => {
	const response = await core.Got.get("HelixApp")<{ data: SubscriptionData[]; message?: string; }>({
		method: "POST",
		url: "eventsub/subscriptions",
		json: {
			type,
			version,
			condition,
			transport: { method: "webhook", callback, secret }
		}
	});

	// 409 = existiert bereits, das ist fuer uns Erfolg
	if (response.ok || response.statusCode === 409) {
		return "ok";
	}
	// 403 einzeilig: in Nicht-Mod-Channels erwartet, sonst fuellten 22 Channels x 2 Abos alle 2 min das Fehlerlog
	if (response.statusCode === 403) {
		console.warn(`[twitch] EventSub-Abo ${type} fuer ${condition.broadcaster_user_id} abgelehnt (403, keine Rechte)`);
		return "forbidden";
	}

	console.warn("EventSub-Abo fehlgeschlagen", { type, condition, statusCode: response.statusCode, body: response.body });
	return "failed";
};

/**
 * Nach einem 403 dasselbe Abo erst nach 6 h wieder versuchen (auto-join gleicht alle 2 min ab). Der Chat laeuft so
 * lange ueber IRC; nach einem Neustart wird sofort neu versucht.
 */
export const FORBIDDEN_SUBSCRIPTION_RETRY = 6 * 60 * 60_000;
export const subscriptionKey = (sub: { type: string; condition: Record<string, string>; }) => (
	`${sub.type}:${Object.entries(sub.condition).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(",")}`
);
export const filterRetryDue = <T extends { type: string; condition: Record<string, string>; }>(
	subs: readonly T[],
	forbiddenUntil: ReadonlyMap<string, number>,
	now = Date.now()
): T[] => subs.filter(sub => (forbiddenUntil.get(subscriptionKey(sub)) ?? 0) <= now);

export const deleteSubscription = async (id: string) => {
	const response = await core.Got.get("HelixApp")({
		method: "DELETE",
		url: "eventsub/subscriptions",
		searchParams: { id },
		responseType: "text"
	});

	return response.ok;
};

/** Abos, die jeder gejointe Channel braucht */
export const getChannelSubscriptionDefinitions = (broadcasterId: string, selfId: string) => [
	{ type: "channel.chat.message", version: "1", condition: { broadcaster_user_id: broadcasterId, user_id: selfId } },
	{ type: "stream.online", version: "1", condition: { broadcaster_user_id: broadcasterId } },
	{ type: "stream.offline", version: "1", condition: { broadcaster_user_id: broadcasterId } },
	{ type: "channel.chat.notification", version: "1", condition: { broadcaster_user_id: broadcasterId, user_id: selfId } }
] as const;

/** channel.follow v2 braucht moderator:read:followers - nur fuer Channels mit Follow-Schutz (wie sb-v2s follow-announce) */
export const getFollowSubscriptionDefinition = (broadcasterId: string, selfId: string) => (
	{ type: "channel.follow", version: "2", condition: { broadcaster_user_id: broadcasterId, moderator_user_id: selfId } }
);

/** Vergleich Soll/Ist: welche Abos fehlen fuer unseren Callback */
export const findMissingSubscriptions = <T extends { type: string; condition: Record<string, string>; }>(
	wanted: readonly T[],
	existing: readonly SubscriptionData[],
	callback: string
): T[] => wanted.filter(want => !existing.some(have => (
	have.type === want.type
	&& have.transport.callback === callback
	&& have.status === "enabled"
	&& Object.entries(want.condition).every(([key, value]) => have.condition[key] === value)
)));

/* ---------- Helix-Abfragen ---------- */

export type HelixUser = {
	id: string;
	login: string;
	display_name: string;
	type: string;
	broadcaster_type: string;
	description: string;
	profile_image_url: string;
	created_at: string;
};

/** Twitch-User per Login (oder per ID mit byId) - null, wenn es ihn nicht gibt */
export const fetchTwitchUser = async (identifier: string, options: { byId?: boolean; } = {}): Promise<HelixUser | null> => {
	const key = (options.byId) ? "id" : "login";
	const value = (options.byId) ? identifier : identifier.toLowerCase().replace(/^@/, "");
	const response = await core.Got.get("Helix")<{ data: HelixUser[]; }>({
		url: "users",
		searchParams: { [key]: value }
	});

	if (response.statusCode === 400) {
		return null; // ungueltiger Login
	}
	else if (!response.ok) {
		throw new SupiError({ message: "Helix users request failed", args: { statusCode: response.statusCode } });
	}

	return response.body.data[0] ?? null;
};

/** Channels, in denen der Bot-Account Mod ist (Helix, Scope user:read:moderated_channels); null bei Fehler */
export const fetchModeratedChannels = async (userId: string): Promise<{ id: string; login: string; }[] | null> => {
	const result: { id: string; login: string; }[] = [];
	let cursor: string | undefined;
	do {
		const response = await core.Got.get("Helix")<{ data: { broadcaster_id: string; broadcaster_login: string; }[]; pagination?: { cursor?: string; }; }>({
			url: "moderation/channels",
			searchParams: { user_id: userId, first: 100, ...(cursor ? { after: cursor } : {}) }
		});

		// Fehler nie als "leere Liste" melden - sonst sieht ein Ausfall aus wie "nirgends Mod"
		if (!response.ok) {
			return null;
		}

		result.push(...response.body.data.map(i => ({ id: i.broadcaster_id, login: i.broadcaster_login })));
		cursor = response.body.pagination?.cursor;
	} while (cursor);

	return result;
};
