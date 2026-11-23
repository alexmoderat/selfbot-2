import { randomBytes } from "node:crypto";

/**
 * OAuth-Tokens der Nutzer (Block 9), aus sb-v2s auth-server.ts (getValidToken, forceRefreshToken, generateAuthUrl).
 * Ausgestellt ueber sb-v2s Auth-App (TWITCH_AUTH_CLIENT_ID/SECRET) - damit lassen sich sb-v2s user_tokens beim Umstieg
 * uebernehmen (alexmoderat, 24.10.2026). Die Redirect-URL ${WEB_BASE_URL}/callback muss in dieser App eingetragen sein.
 */
const STATE_PREFIX = "selfbot-oauth-state-";
const STATE_TTL = 30 * 60_000;
const REFRESH_MARGIN = 5 * 60_000;

// Wie sb-v2s generateAuthUrl (Nutzer-Links)
export const USER_SCOPES = [
	"chat:read", "chat:edit", "user:read:chat", "user:write:chat", "user:bot",
	"moderator:manage:automod", "moderator:manage:automod_settings", "moderator:read:suspicious_users",
	"moderator:manage:chat_messages", "moderator:manage:chat_settings", "moderator:manage:blocked_terms",
	"moderator:read:chatters", "user:manage:chat_color", "channel:manage:broadcast", "channel:manage:vips",
	"user:read:follows", "moderator:manage:banned_users", "moderation:read", "user:read:moderated_channels",
	"user:manage:blocked_users", "moderator:read:followers", "moderator:manage:warnings", "channel:manage:moderators",
	"channel:moderate", "channel:read:stream_key", "moderator:manage:unban_requests", "moderator:read:moderators",
	"moderator:read:vips", "channel:read:subscriptions"
];
export const ADD_BOT_SCOPES = ["chat:read", "chat:edit", "moderator:manage:banned_users", "moderator:manage:suspicious_users", "channel:read:subscriptions", "moderator:read:followers"];

export type PendingState = {
	type: "user" | "bot" | "add_bot" | "login" | "stats_stream" | "kick_bot";
	username?: string;
	/** Beitritt mit Haekchen "Also make the bot a mod": der Bot setzt sich mit dem Token des Streamers selbst als Mod */
	mod?: boolean;
	/** PKCE-Verifier (Kick, OAuth 2.1) */
	verifier?: string;
};

type TokenRow = { Login: string; User_ID: string | null; Access_Token: string; Refresh_Token: string | null; Expires: number | null; };

export const baseUrl = () => (process.env.WEB_BASE_URL ?? "").replace(/\/+$/, "");
export const authClient = () => {
	const id = process.env.TWITCH_AUTH_CLIENT_ID;
	const secret = process.env.TWITCH_AUTH_CLIENT_SECRET;
	return (id && secret) ? { id, secret } : null;
};

/** Link fuer einen Nutzer, der sich autorisieren soll (followage, settitle, ...) */
export const authLink = (login: string) => `${baseUrl()}/auth/${encodeURIComponent(login.toLowerCase())}`;

export const createState = async (data: PendingState) => {
	const state = randomBytes(16).toString("hex");
	await core.Cache.setByPrefix(`${STATE_PREFIX}${state}`, JSON.stringify(data), { expiry: STATE_TTL });
	return state;
};

export const consumeState = async (state: string): Promise<PendingState | null> => {
	const key = `${STATE_PREFIX}${state}`;
	const raw = await core.Cache.getByPrefix(key) as string | null;
	if (!raw) {
		return null;
	}
	await core.Cache.setByPrefix(key, null, { expiry: 1 });
	return JSON.parse(raw) as PendingState;
};

/** Twitch-Autorisierungs-URL; clientId = Auth-App, beim Bot-Konto die eigene App (TWITCH_CLIENT_ID) */
export const buildAuthorizeUrl = (options: { clientId: string; redirectPath: string; scopes: readonly string[]; state: string; forceVerify: boolean; }) => {
	const params = new URLSearchParams({
		client_id: options.clientId,
		redirect_uri: `${baseUrl()}${options.redirectPath}`,
		response_type: "code",
		scope: options.scopes.join(" "),
		state: options.state,
		force_verify: String(options.forceVerify)
	});
	return `https://id.twitch.tv/oauth2/authorize?${params.toString()}`;
};

type TokenResponse = { access_token: string; refresh_token?: string; expires_in: number; };

export const exchangeCode = async (code: string, client: { id: string; secret: string; }, redirectPath: string) => {
	const response = await core.Got.get("Global")<TokenResponse>({
		method: "POST",
		url: "https://id.twitch.tv/oauth2/token",
		form: {
			client_id: client.id,
			client_secret: client.secret,
			code,
			grant_type: "authorization_code",
			redirect_uri: `${baseUrl()}${redirectPath}`
		}
	});
	if (!response.ok) {
		throw new Error(`Token-Tausch fehlgeschlagen (${response.statusCode}): ${JSON.stringify(response.body)}`);
	}
	return response.body;
};

/** Wem gehoert der Token (oauth2/validate)? null bei ungueltigem Token */
export const validateToken = async (accessToken: string) => {
	const response = await core.Got.get("Global")<{ login: string; user_id: string; client_id: string; }>({
		url: "https://id.twitch.tv/oauth2/validate",
		headers: { Authorization: `Bearer ${accessToken}` }
	}).catch(() => null);
	return (response?.ok) ? response.body : null;
};

export const saveToken = async (login: string, userId: string | null, token: TokenResponse) => {
	const row = await core.Query.getRow("selfbot2_data", "User_Token");
	await row.load(login.toLowerCase(), true);
	if (!row.loaded) {
		row.setValues({ Login: login.toLowerCase() });
	}
	row.setValues({
		User_ID: userId,
		Access_Token: token.access_token,
		Refresh_Token: token.refresh_token ?? null,
		Expires: Date.now() + token.expires_in * 1000
	});
	await row.save({ skipLoad: true });
};

export const getToken = async (login: string) => await core.Query.getRecordset<TokenRow | undefined>(rs => rs
	.select("Login", "User_ID", "Access_Token", "Refresh_Token", "Expires")
	.from("selfbot2_data", "User_Token")
	.where("Login = %s", login.toLowerCase())
	.single()
);

const refresh = async (row: TokenRow) => {
	const client = authClient();
	if (!client || !row.Refresh_Token) {
		return null;
	}

	const response = await core.Got.get("Global")<TokenResponse>({
		method: "POST",
		url: "https://id.twitch.tv/oauth2/token",
		form: { client_id: client.id, client_secret: client.secret, grant_type: "refresh_token", refresh_token: row.Refresh_Token }
	}).catch(() => null);

	if (!response?.ok) {
		console.warn(`[user-tokens] Erneuern fehlgeschlagen fuer ${row.Login}: ${response?.statusCode ?? "Netzwerk"}`);
		return null;
	}

	await saveToken(row.Login, row.User_ID, response.body);
	return response.body.access_token;
};

/** Gueltiger Access-Token, 5 min vor Ablauf erneuert; null ohne Token oder wenn Erneuern scheitert */
export const getValidToken = async (login: string) => {
	const row = await getToken(login);
	if (!row) {
		return null;
	}
	if (row.Expires && Date.now() > Number(row.Expires) - REFRESH_MARGIN) {
		return await refresh(row);
	}
	return row.Access_Token;
};

/** Nach einem 401 erneuern, egal was Expires sagt */
export const forceRefreshToken = async (login: string) => {
	const row = await getToken(login);
	return (row) ? await refresh(row) : null;
};

/** Helix mit einem Nutzer-Token (Client-ID der Auth-App) - fuer followage, settitle/setgame, /v1 */
export const helixAsUser = async <T>(token: string, options: { method?: "GET" | "PATCH" | "POST"; url: string; searchParams?: Record<string, string | number>; json?: unknown; }) => {
	const client = authClient();
	return await core.Got.get("Global")<T>({
		method: options.method ?? "GET",
		url: `https://api.twitch.tv/helix/${options.url}`,
		searchParams: options.searchParams,
		...((options.json !== undefined) ? { json: options.json } : {}),
		headers: { Authorization: `Bearer ${token}`, "Client-Id": client?.id ?? "" },
		timeout: { request: 8000 }
	});
};
