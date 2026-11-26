import { SupiError } from "supi-core";

// Twitch-GQL wie in sb-v2 (src/services/twitch-api.ts): oeffentlich ohne Login (gqlPublic) und mit dem
// Web-Session-Token von alexmoderat (TWITCH_WEB_TOKEN) fuer Felder/Mutationen, die anonym nicht gehen.

export const GQL_PUBLIC_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
/**
 * Client-ID des Rollen-Crawlers (w77hxhx, 01.10.2026): mit einem eigenen Token aus dem Device-Login (yarn crawl-login)
 * ohne Integrity-Check. Mit der Web-ID scheitert dort jede zweite Listenseite ("failed integrity check", 26.11.2026).
 */
export const GQL_CRAWL_CLIENT_ID = "ue6666qo983tsx6so1t0vnawi233wa";
const GQL_URL = "https://gql.twitch.tv/gql";

type GqlResponse<T> = { data?: T | null; errors?: { message?: string; }[]; };

export const gqlPublic = async <T = Record<string, unknown>>(query: string): Promise<T | null> => {
	const response = await core.Got.get("Global")<GqlResponse<T>>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": GQL_PUBLIC_CLIENT_ID },
		json: { query },
		timeout: { request: 6000 }
	});

	return response.body.data ?? null;
};

/** Mit Crawler-Token, Antwort unausgewertet (Teilfehler und Statuscode sichtbar); ohne TWITCH_CRAWL_TOKEN Fehler */
export const gqlCrawlRaw = async <T = Record<string, unknown>>(body: Record<string, unknown>) => {
	const token = process.env.TWITCH_CRAWL_TOKEN;
	if (!token) {
		throw new SupiError({ message: "crawlToken not configured" });
	}

	const response = await core.Got.get("Global")<{ data?: T; errors?: { message?: string; path?: (string | number)[]; }[]; }>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": GQL_CRAWL_CLIENT_ID, Authorization: `OAuth ${token}` },
		json: body,
		timeout: { request: 8000 }
	});

	return { statusCode: response.statusCode, data: response.body.data, errors: response.body.errors ?? [] };
};

/** Mit Web-Token; ohne TWITCH_WEB_TOKEN Fehler, GQL-Fehler werden geworfen (ein 200 ist kein Erfolg) */
export const gqlAuth = async <T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> => {
	const token = process.env.TWITCH_WEB_TOKEN;
	if (!token) {
		throw new SupiError({ message: "webToken not configured" });
	}

	const response = await core.Got.get("Global")<GqlResponse<T>>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": GQL_PUBLIC_CLIENT_ID, Authorization: `OAuth ${token}` },
		json: body,
		timeout: { request: 8000 }
	});

	if (response.body.errors?.length) {
		throw new SupiError({ message: response.body.errors[0]?.message ?? "GQL error" });
	}
	else if (!response.body.data) {
		throw new SupiError({ message: `GQL request failed (${response.statusCode})` });
	}

	return response.body.data;
};

export type GqlUserInfo = {
	login: string;
	displayName: string;
	id: string | null;
	banned: boolean;
	banReason: string | null;
};

type UserResult = {
	userResultByLogin: null
		| { __typename: "User"; id: string; login: string; displayName: string; }
		| { __typename: "UserDoesNotExist"; reason: string | null; };
};

/** User per oeffentlichem GQL inkl. Sperr-Status (gesperrte Accounts liefern UserDoesNotExist + Grund) */
export const getUserInfo = async (username: string): Promise<GqlUserInfo | null> => {
	const login = username.toLowerCase().trim();
	const data = await gqlPublic<UserResult>(`{
		userResultByLogin(login: ${JSON.stringify(login)}) {
			__typename
			... on User { id login displayName }
			... on UserDoesNotExist { reason }
		}
	}`);

	const result = data?.userResultByLogin;
	if (!result) {
		return null;
	}

	if (result.__typename === "UserDoesNotExist") {
		// user(lookupType: ALL) liefert trotz Sperre noch die ID (in sb-v2 per curl verifiziert, 01.09.2026)
		const fallback = await gqlPublic<{ user: { id: string; } | null; }>(`{ user(login: ${JSON.stringify(login)}, lookupType: ALL) { id } }`).catch(() => null);
		return {
			login,
			displayName: login,
			id: fallback?.user?.id ?? null,
			banned: true,
			banReason: result.reason || "UNKNOWN"
		};
	}

	return { login: result.login, displayName: result.displayName, id: result.id, banned: false, banReason: null };
};

/**
 * Live-Stream eines Accounts als Bot bei Twitch melden ("fake_live" aus !report: spam/bots, LIVESTREAM_REPORT) -
 * fuer die Fake-Live-Erkennung (alexmoderat, 30.09.2026: "das ist auch schon ToS also ganz ehrlich just chatting
 * aber was anderes zeigen"). Ohne TWITCH_WEB_TOKEN wirft gqlAuth.
 */
export const reportFakeLive = async (userId: string, comment: string): Promise<string | null> => {
	const sessionId = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
	const mutation = `
		mutation ReportWizard_CreateReport {
			reportUserContent(input: {
				content: LIVESTREAM_REPORT,
				contentMetadata: { channelID: ${JSON.stringify(userId)} },
				description: ${JSON.stringify(comment)},
				detailedReason: "bots",
				dsaArgs: { reporterEmail: "" },
				reason: "spam",
				sessionID: ${JSON.stringify(sessionId)},
				targetUserID: ${JSON.stringify(userId)},
				uiEntryPoint: "moderation_user_details"
			}) {
				error { __typename }
			}
		}`;

	const data = await gqlAuth<{ reportUserContent?: { error?: { __typename?: string; } | null; }; }>({ query: mutation, variables: {} });
	return data.reportUserContent?.error?.__typename ?? null;
};

// Twitch begrenzt die Root-Aliase pro Query - mehr als 15 brachen in sb-v2 die ganze Antwort ab
const GQL_ROOT_ALIAS_LIMIT = 15;
type BanStatusResult = { __typename: string; reason?: string | null; } | null;

/**
 * Sperr-Status vieler Logins in einem GQL-Batch, aus sb-v2s getBanStatusBatch (ban-check, checksuspended).
 * Eine fehlgeschlagene Gruppe wirft: ein Teilergebnis liesse ban-check fehlende Channels als "nicht gefunden" zaehlen.
 * Nur "User" und "UserDoesNotExist" sind verlaessliche Signale - alles andere (sporadisch "UserError" fuer normale
 * Accounts, 27.08.2026) fehlt in der Map, statt als Ban oder Entwarnung gewertet zu werden.
 */
export const getBanStatusBatch = async (logins: readonly string[]) => {
	const result = new Map<string, { banned: boolean; banReason: string | null; }>();
	const clean = logins.map(i => i.toLowerCase().trim());
	const groups: string[][] = [];
	for (let i = 0; i < clean.length; i += GQL_ROOT_ALIAS_LIMIT) {
		groups.push(clean.slice(i, i + GQL_ROOT_ALIAS_LIMIT));
	}
	if (groups.length === 0) {
		return result;
	}

	const body = groups.map(group => ({
		query: `{ ${group.map((login, i) => `c${i}: userResultByLogin(login: ${JSON.stringify(login)}) { __typename ... on UserDoesNotExist { reason } ... on User { id } }`).join("\n")} }`
	}));

	const response = await core.Got.get("Global")<GqlResponse<Record<string, BanStatusResult>>[]>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": GQL_PUBLIC_CLIENT_ID },
		json: body,
		timeout: { request: 10_000 }
	});

	const answers = (Array.isArray(response.body)) ? response.body : [];
	const failed = groups.findIndex((_group, index) => !answers[index]?.data);
	if (!response.ok || failed !== -1) {
		throw new SupiError({ message: `getBanStatusBatch: ${answers[failed]?.errors?.[0]?.message ?? `HTTP ${response.statusCode}`}` });
	}

	groups.forEach((group, groupIndex) => {
		const data = answers[groupIndex].data as Record<string, BanStatusResult>;
		group.forEach((login, i) => {
			const entry = data[`c${i}`];
			if (entry?.__typename === "UserDoesNotExist") {
				result.set(login, { banned: true, banReason: entry.reason || "UNKNOWN" });
			}
			else if (entry?.__typename === "User") {
				result.set(login, { banned: false, banReason: null });
			}
		});
	});

	return result;
};

/**
 * GQL ueber die SmartBox-Client-Id mit eigenem Token (SMARTBOX_GQL_CLIENT_ID/SMARTBOX_GQL_TOKEN), aus sb-v2s gqlSmartbox -
 * schaltet Felder frei, die anonym gesperrt sind (subage, chatters ohne Mod, Editor-Weg). null ohne Konfiguration.
 */
export const gqlSmartbox = async <T = Record<string, unknown>>(query: string): Promise<T | null> => {
	const clientId = process.env.SMARTBOX_GQL_CLIENT_ID;
	const token = process.env.SMARTBOX_GQL_TOKEN;
	if (!clientId || !token) {
		return null;
	}

	const response = await core.Got.get("Global")<GqlResponse<T>>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": clientId, Authorization: `OAuth ${token}` },
		json: { query },
		timeout: { request: 6000 }
	});

	if (!response.ok) {
		throw new SupiError({ message: `SmartBox GQL failed (${response.statusCode})` });
	}

	return response.body.data ?? null;
};

/**
 * Ob ein Login-Name frei ist, wie Twitch es bei Registrierung/Umbenennung prueft - anonym blockt der Integrity-Check,
 * ueber SmartBox geht es (alexmoderat, 30.10.2026). Erfasst auch reservierte und zu kurze Namen, die keine User-Suche
 * findet. null, wenn die Abfrage nicht moeglich ist.
 */
export const isUsernameAvailable = async (login: string): Promise<boolean | null> => {
	if (!/^\w+$/.test(login)) {
		return null;
	}

	const data = await gqlSmartbox<{ isUsernameAvailable: boolean | null; }>(`{ isUsernameAvailable(username: "${login}") }`).catch(() => null);
	return data?.isUsernameAvailable ?? null;
};

/** Oeffentliches GQL mit einem Wiederholungsversuch nach 500 ms (wie sb-v2s gqlPublicRetry) */
const gqlPublicRetry = async <T>(query: string, retries = 1): Promise<T | null> => {
	for (let attempt = 0; ; attempt++) {
		try {
			return await gqlPublic<T>(query);
		}
		catch (e) {
			if (attempt >= retries) {
				throw e;
			}
			await new Promise(resolve => setTimeout(resolve, 500));
		}
	}
};

export type VodInfo = { id: string; createdAt: string; lengthSeconds: number; game: string | null; };
export type VodMoment = { game: string; durationMs: number; };

type VideoEdges = { user: { videos: { edges: { node: { id: string; createdAt: string; lengthSeconds: number; game: { displayName: string; } | null; }; }[]; } | null; } | null; };

/** Letzte Archiv-VODs (neueste zuerst); ein zweiter Versuch, wenn Twitch "videos" kurz leer liefert (sb-v2) */
export const getRecentVods = async (login: string, limit = 20): Promise<VodInfo[]> => {
	let edges: NonNullable<NonNullable<VideoEdges["user"]>["videos"]>["edges"] = [];
	for (let attempt = 0; attempt <= 1; attempt++) {
		const data = await gqlPublicRetry<VideoEdges>(`{
			user(login: ${JSON.stringify(login.toLowerCase())}) {
				videos(first: ${Math.trunc(limit)}, type: ARCHIVE, sort: TIME) {
					edges { node { id createdAt lengthSeconds game { displayName } } }
				}
			}
		}`);

		edges = data?.user?.videos?.edges ?? [];
		if (edges.length > 0 || data?.user?.videos !== null) {
			break;
		}
		await new Promise(resolve => setTimeout(resolve, 500));
	}

	return edges.map(i => ({ id: i.node.id, createdAt: i.node.createdAt, lengthSeconds: i.node.lengthSeconds, game: i.node.game?.displayName ?? null }));
};

/** Kategorie-Kapitel eines VODs (VIDEO_CHAPTER_MARKERS) - kein Helix-Gegenstueck */
export const getVodGameMoments = async (videoId: string): Promise<VodMoment[]> => {
	const data = await gqlPublicRetry<{ video: { moments: { edges: { node: { durationMilliseconds: number; description: string; }; }[]; } | null; } | null; }>(`{
		video(id: ${JSON.stringify(videoId)}) {
			moments(momentRequestType: VIDEO_CHAPTER_MARKERS) { edges { node { durationMilliseconds description } } }
		}
	}`);

	return (data?.video?.moments?.edges ?? []).map(i => ({ game: i.node.description, durationMs: i.node.durationMilliseconds }));
};

/** Start des letzten Streams laut Twitch (auch ohne VOD), ISO oder null */
export const getLastBroadcastStart = async (login: string): Promise<string | null> => {
	const data = await gqlPublicRetry<{ user: { lastBroadcast: { startedAt: string | null; } | null; } | null; }>(`{ user(login: ${JSON.stringify(login.toLowerCase())}) { lastBroadcast { startedAt } } }`);
	return data?.user?.lastBroadcast?.startedAt ?? null;
};

/* ---------- Block 7: Twitch-Infos (aus sb-v2s src/services/twitch-api.ts) ---------- */

export type UserProfileRoles = {
	isAffiliate: boolean;
	isPartner: boolean;
	isStaff: boolean | null;
	isSiteAdmin: boolean | null;
	isGlobalMod: boolean | null;
	isExtensionsDeveloper: boolean;
};

export type UserProfile = {
	login: string;
	displayName: string;
	id: string | null;
	banned: boolean;
	banReason: string | null;
	bio: string | null;
	createdAt: string | null;
	chatColor: string | null;
	logo: string | null;
	banner: string | null;
	followers: number | null;
	roles: UserProfileRoles | null;
	lastBroadcast: { startedAt: string | null; title: string | null; } | null;
	stream: { type: string; viewer_count: number; game_name: string | null; started_at: string; title: string; } | null;
};

type RawProfile = {
	userResultByLogin: null
		| { __typename: "UserDoesNotExist"; reason: string | null; }
		| {
			__typename: "User";
			id: string; login: string; displayName: string; description: string | null;
			createdAt: string | null; chatColor: string | null;
			profileImageURL: string | null; bannerImageURL: string | null;
			followers: { totalCount: number; } | null;
			roles: Partial<UserProfileRoles> | null;
			lastBroadcast: { startedAt: string | null; title: string | null; } | null;
			stream: { type: string; viewersCount: number; createdAt: string; title: string; game: { name: string; } | null; } | null;
		};
};

/**
 * Ausfuehrliches Profil per oeffentlichem GQL (sb-v2s getUserInfo) - fuer user/whois und bio.
 * Gesperrte Accounts: user(lookupType: ALL) liefert trotzdem id/createdAt/lastBroadcast (sb-v2, 01.09.2026).
 * null bei GQL-Fehler.
 */
export const getUserProfile = async (username: string): Promise<UserProfile | null> => {
	const login = username.toLowerCase().trim();
	let data: RawProfile | null;
	try {
		data = await gqlPublic<RawProfile>(`{
			userResultByLogin(login: ${JSON.stringify(login)}) {
				__typename
				... on User {
					id login displayName description createdAt chatColor
					profileImageURL(width: 300)
					bannerImageURL
					followers { totalCount }
					roles { isAffiliate isPartner isStaff isSiteAdmin isGlobalMod isExtensionsDeveloper }
					lastBroadcast { startedAt title }
					stream { type viewersCount createdAt title game { name } }
				}
				... on UserDoesNotExist { reason }
			}
		}`);
	}
	catch (e) {
		console.warn("[twitch-gql] getUserProfile fehlgeschlagen", e);
		return null;
	}

	const result = data?.userResultByLogin;
	if (!result) {
		return null;
	}

	if (result.__typename === "UserDoesNotExist") {
		type Fallback = { user: { id: string; createdAt: string | null; lastBroadcast: { startedAt: string | null; title: string | null; } | null; } | null; };
		const fallback = await gqlPublic<Fallback>(`{ user(login: ${JSON.stringify(login)}, lookupType: ALL) {
			id createdAt lastBroadcast { startedAt title }
		} }`).catch(() => null);

		return {
			login,
			displayName: login,
			id: fallback?.user?.id ?? null,
			banned: true,
			banReason: result.reason || "UNKNOWN",
			bio: null,
			createdAt: fallback?.user?.createdAt ?? null,
			chatColor: null,
			logo: null,
			banner: null,
			followers: null,
			roles: null,
			lastBroadcast: fallback?.user?.lastBroadcast ?? null,
			stream: null
		};
	}

	return {
		login: result.login,
		displayName: result.displayName,
		id: result.id,
		banned: false,
		banReason: null,
		bio: result.description || null,
		createdAt: result.createdAt || null,
		chatColor: result.chatColor || null,
		logo: result.profileImageURL || null,
		banner: result.bannerImageURL || null,
		followers: result.followers?.totalCount ?? null,
		roles: {
			isAffiliate: result.roles?.isAffiliate ?? false,
			isPartner: result.roles?.isPartner ?? false,
			isStaff: result.roles?.isStaff ?? null,
			isSiteAdmin: result.roles?.isSiteAdmin ?? null,
			isGlobalMod: result.roles?.isGlobalMod ?? null,
			isExtensionsDeveloper: result.roles?.isExtensionsDeveloper ?? false
		},
		lastBroadcast: result.lastBroadcast ?? null,
		stream: (result.stream)
			? {
				type: result.stream.type,
				viewer_count: result.stream.viewersCount,
				game_name: result.stream.game?.name ?? null,
				started_at: result.stream.createdAt,
				title: result.stream.title
			}
			: null
	};
};

/** Warum der Web-Token-Account im Channel nicht schreiben darf (z.B. CHANNEL_HAS_CONSEQUENCE); null ohne Token/bei Fehler */
export const getChatRestrictedReasons = async (login: string): Promise<string[] | null> => {
	try {
		const data = await gqlAuth<{ channel: { self: { chatRestrictedReasons: string[] | null; } | null; } | null; }>({
			query: `query ChannelHasConsequence($channelLogin: String!) {
				channel: user(login: $channelLogin) { id self { chatRestrictedReasons } }
			}`,
			variables: { channelLogin: login.toLowerCase().trim() }
		});
		return data.channel?.self?.chatRestrictedReasons ?? null;
	}
	catch {
		return null;
	}
};

const CHANNEL_POINTS_CONTEXT_HASH = "7fe050e3761eb2cf258d70ee1a21cbd76fa8cf3d7e7b12fc437e7029d446b5e3";

/** Kanalpunkte des Web-Token-Accounts in einem Channel (sb-v2s getChannelPointsBalance); null bei Fehler */
export const getChannelPointsBalance = async (channelLogin: string): Promise<number | null> => {
	const token = process.env.TWITCH_WEB_TOKEN;
	if (!token) {
		return null;
	}

	type Body = { data?: { community?: { channel?: { self?: { communityPoints?: { balance?: number; }; }; }; }; }; }[];
	const response = await core.Got.get("Global")<Body>({
		method: "POST",
		url: GQL_URL,
		headers: { "Client-Id": GQL_PUBLIC_CLIENT_ID, Authorization: `OAuth ${token}` },
		json: [{
			operationName: "ChannelPointsContext",
			variables: { channelLogin: channelLogin.toLowerCase().trim(), includeGoalTypes: ["CREATOR", "BOOST"] },
			extensions: { persistedQuery: { version: 1, sha256Hash: CHANNEL_POINTS_CONTEXT_HASH } }
		}],
		timeout: { request: 8000 }
	}).catch(() => null);

	const balance = response?.body[0]?.data?.community?.channel?.self?.communityPoints?.balance;
	return (typeof balance === "number") ? balance : null;
};

const CHANNELS_WITH_ROLE_HASH = "46f9085d9c6295dc9ba6c7db1c61355c9c2ed6380048fc4e3d1f8fb3470f186b";
const MY_EDITABLE_CHANNELS_HASH = "41f21b92feac17acf29ccb9ee01e07308f229ede3893a4f34439c755496dc821";

export type RoleChannels = { userId: string; logins: string[]; hasNextPage: boolean; };
type RoleConnection = { edges?: ({ node?: { login?: string; } | null; } | null)[]; pageInfo?: { hasNextPage?: boolean; }; };

const toRoleChannels = (userId: unknown, connection: RoleConnection | undefined): RoleChannels | null => (
	(Array.isArray(connection?.edges))
		? {
			userId: String(userId),
			logins: connection.edges.map(i => i?.node?.login).filter((i): i is string => Boolean(i)),
			hasNextPage: Boolean(connection.pageInfo?.hasNextPage)
		}
		: null
);

/**
 * Channels, in denen der Web-Token-Account eine Rolle hat (Dashboard "My Assigned Roles"; roleId z. B. "lead_mod").
 * Die Abfrage gilt immer fuer den Token-Besitzer, nicht fuer andere User.
 */
export const getChannelsWithRole = async (roleId = "lead_mod") => {
	const data = await gqlAuth<{ currentUser?: { id: string; channelsWithRole?: RoleConnection; }; }>({
		operationName: "ChannelsWithRole",
		variables: { roleId },
		extensions: { persistedQuery: { version: 1, sha256Hash: CHANNELS_WITH_ROLE_HASH } }
	});
	return toRoleChannels(data.currentUser?.id, data.currentUser?.channelsWithRole);
};

/** Channels, in denen der Web-Token-Account Editor ist */
export const getEditableChannels = async () => {
	const data = await gqlAuth<{ currentUser?: { id: string; editableChannels?: RoleConnection; }; }>({
		operationName: "MyEditableChannels",
		variables: {},
		extensions: { persistedQuery: { version: 1, sha256Hash: MY_EDITABLE_CHANNELS_HASH } }
	});
	return toRoleChannels(data.currentUser?.id, data.currentUser?.editableChannels);
};
