import { SupiError } from "supi-core";

// Twitch-Hilfsfunktionen wie Supibots platforms/twitch-utils.ts:
// Tokens, Event-Typen und Helix-Abfragen (IRC, PubSub und EventSub-WebSocket, kein Webhook).

export type TwitchBadge = { set_id: string; id: string; info: string; };
export type TwitchMessageData = {
	messageId: string;
	/** Anzeigename mit Gross-/Kleinschreibung (chatter_user_name) */
	displayName: string;
	badges: TwitchBadge[];
	color: string | null;
	replyParentMessageId: string | null;
	messageType: string;
	/** Roher IRC-Tag "emotes" (native Twitch-Emotes, "25:0-4/1902:6-10"); leer ohne IRC */
	emotesRaw: string;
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

/**
 * Fester User-Token (TWITCH_USER_TOKEN): manche Tokens laufen nie ab (expires_in 0 bei /oauth2/validate) und haben
 * keinen Refresh-Token. Dann gehoert der Token zu der App mit TWITCH_USER_CLIENT_ID - Helix verlangt die passende
 * Client-ID im Header. Ohne TWITCH_USER_TOKEN gilt der Refresh-Ablauf unten.
 */
export const hasStaticUserToken = () => Boolean(process.env.TWITCH_USER_TOKEN);
export const getUserClientId = (): string | undefined => (
	(hasStaticUserToken()) ? process.env.TWITCH_USER_CLIENT_ID ?? process.env.TWITCH_CLIENT_ID : process.env.TWITCH_CLIENT_ID
);

let userTokenPromise: Promise<string> | null = null;
export const getUserToken = async (): Promise<string> => {
	if (process.env.TWITCH_USER_TOKEN) {
		return process.env.TWITCH_USER_TOKEN;
	}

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
	if (hasStaticUserToken()) {
		return;
	}

	await core.Cache.setByPrefix(USER_TOKEN_KEY, null, { expiry: 1 });
};

export const invalidateAppToken = async () => {
	await core.Cache.setByPrefix(APP_TOKEN_KEY, null, { expiry: 1 });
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
	/** Nur IRC: roher Tag "emotes" (native Twitch-Emotes) */
	emotes_raw?: string;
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
	emotesRaw: event.emotes_raw ?? "",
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
