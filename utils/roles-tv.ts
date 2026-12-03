import { setTimeout as sleep } from "node:timers/promises";
import { fetchRoleGrant } from "./mod-since.ts";
import type { ModStats } from "./mod-stats.ts";
import { parseRemovals, reachedSince, toUtcStamp, type Removal, type TvLogEntry } from "./role-removals.ts";

/**
 * roles.tv-API (https://roles.tv/api) fuer Mod-/VIP-Listen, aus sb-v2s v2/utils/roles-tv.ts.
 * Paginiert per Cursor und nennt die echte Gesamtzahl (GQL liefert hoechstens 100 Eintraege).
 * Fremdes Projekt ohne Rate-Limit-Zusage: echte Fehler werfen, nur ein bestaetigtes 404 liefert null.
 *
 * Anders als sb-v2 (singletons/roles.ts) ohne eigene Rollen-Tabelle - alexmoderat, 23.10.2026:
 * "rollen brauchen wir gar nicht speichern kommen ja ohnehin von der roles.tv website".
 */

const BASE = "https://roles.tv/api";
const PER_PAGE = 100;
// = 30.000 Eintraege (potatbotat lag am 26.11.2026 bei 8912); als Namensliste noch unter dem 400.000-Zeichen-Limit des Paste-Servers
const MAX_PAGES = 300;
const TIMEOUT_MS = 10_000;

export type TvRole = "moderators" | "vips";
export type TvEntry = { login: string; displayName?: string; grantedAt: string | null; };

type TvPage = {
	data?: { login?: string; displayName?: string | null; grantedAt?: string | null; active?: boolean; }[];
	total?: number;
	cursor?: string | null;
};

const paginate = async (path: string): Promise<{ entries: TvEntry[]; total: number; } | null> => {
	const entries: TvEntry[] = [];
	let cursor: string | null = null;
	let total = 0;
	for (let page = 0; page < MAX_PAGES; page++) {
		const response: { statusCode: number; ok: boolean; body: TvPage; } = await core.Got.get("Global")<TvPage>({
			url: `${BASE}${path}`,
			searchParams: { per_page: PER_PAGE, ...((cursor) ? { after: cursor } : {}) },
			headers: { "User-Agent": "alexmoderat-bot" },
			timeout: { request: TIMEOUT_MS }
		}).catch((e: unknown) => {
			throw new Error(`roles.tv ${path} fehlgeschlagen: ${(e instanceof Error) ? e.message : String(e)}`);
		});

		if (response.statusCode === 404) {
			return null;
		}
		else if (!response.ok || typeof response.body !== "object") {
			throw new Error(`roles.tv ${path} fehlgeschlagen: HTTP ${response.statusCode}`);
		}

		total = response.body.total ?? total;
		for (const row of response.body.data ?? []) {
			if (!row.login || row.active === false) {
				continue;
			}
			entries.push({
				login: row.login,
				displayName: row.displayName ?? undefined,
				grantedAt: (row.grantedAt) ? `${String(row.grantedAt).replace(" ", "T")}Z` : null
			});
		}

		cursor = response.body.cursor ?? null;
		if (!cursor) {
			break;
		}
	}

	if (cursor) {
		throw new Error(`roles.tv ${path}: Seitenlimit (${MAX_PAGES} Seiten) erreicht - Liste unvollstaendig`);
	}
	if (entries.length < total * 0.9) {
		throw new Error(`roles.tv ${path}: nur ${entries.length}/${total} Eintraege erhalten`);
	}

	return { entries, total };
};

/** Vollstaendige Rollenliste eines Channels */
export const fetchChannelRoleList = (channel: string, role: TvRole) => (
	paginate(`/stats/channel/${role}/login/${encodeURIComponent(channel.toLowerCase())}`)
);

/** In welchen Channels der User diese Rolle hat */
export const fetchUserRoleList = (login: string, role: TvRole) => (
	paginate(`/stats/user/${role}/login/${encodeURIComponent(login.toLowerCase())}`)
);

type TvSummary = { data?: { partners?: number; affiliates?: number; channelsTotalFollowers?: number; }; };

/** Partner, Affiliates und Follower-Summe der Mod-Channels eines Users (eine Anfrage); null, wenn roles.tv nichts liefert */
export const fetchUserModStats = async (login: string): Promise<ModStats | null> => {
	const response = await core.Got.get("Global")<TvSummary>({
		url: `${BASE}/summary/moderators/login/${encodeURIComponent(login.toLowerCase())}`,
		headers: { "User-Agent": "alexmoderat-bot" },
		timeout: { request: TIMEOUT_MS }
	});

	const data = (response.ok) ? response.body.data : undefined;
	if (data?.partners === undefined || data.affiliates === undefined || data.channelsTotalFollowers === undefined) {
		return null;
	}

	return { partners: data.partners, affiliates: data.affiliates, followers: data.channelsTotalFollowers };
};

/** Hoechstens so viele Seiten je Lauf (je 100 Eintraege; am 27.11.2026 rund 17 Mod-Eintraege je Minute) */
const MAX_LOG_PAGES = 5;
const LOG_PAGE_DELAY_MS = 2000;

/** Seit since entfernte Mods aller Channels aus dem Aenderungsprotokoll (https://roles.tv/api#/Logs/get_logs) */
export const fetchRecentModRemovals = async (since: Date): Promise<Removal[]> => {
	const removals: Removal[] = [];
	let cursor: string | null = null;
	for (let page = 0; page < MAX_LOG_PAGES; page++) {
		if (page > 0) {
			await sleep(LOG_PAGE_DELAY_MS);
		}

		const response: { statusCode: number; ok: boolean; body: { data?: TvLogEntry[]; cursor?: string | null; }; } = await core.Got.get("Global")<{ data?: TvLogEntry[]; cursor?: string | null; }>({
			url: `${BASE}/logs`,
			searchParams: { role: "moderators", per_page: PER_PAGE, ...((cursor) ? { after: cursor } : {}) },
			headers: { "User-Agent": "alexmoderat-bot" },
			timeout: { request: TIMEOUT_MS }
		});
		if (!response.ok || !Array.isArray(response.body?.data)) {
			throw new Error(`roles.tv /logs fehlgeschlagen: HTTP ${response.statusCode}`);
		}

		const entries = response.body.data;
		removals.push(...parseRemovals(entries).filter(i => i.removedAt >= toUtcStamp(since)));
		cursor = response.body.cursor ?? null;
		if (!cursor || reachedSince(entries, since)) {
			break;
		}
	}

	return removals;
};

export type RoleList = { channel: string; role: "mod" | "vip"; entries: TvEntry[]; };

/** Rollenliste eines Channels live von roles.tv; null = Channel unbekannt */
export const getChannelRoles = async (channelRaw: string, role: "mod" | "vip"): Promise<RoleList | null> => {
	const channel = channelRaw.replace(/^[@#]+/, "").toLowerCase();
	const list = await fetchChannelRoleList(channel, (role === "mod") ? "moderators" : "vips");
	return (list) ? { channel, role, entries: list.entries } : null;
};

/**
 * Einzelpruefung fuer mc/vc. Fehlt roles.tv der grantedAt, wird gezielt per GQL fuer genau diesen User
 * nachgefragt (sb-v2, alexmoderat 30.09.2026: "kriegt man das nicht per gql zumindest fuer mich").
 * Fehlt der User bei roles.tv ganz, ebenfalls: roles.tv kennt frisch vergebene Rollen erst verzoegert
 * (alexmoderat, 06.11.2026: pearxs seit 18 Minuten Mod in #jessekettle, mc sagte "not a mod").
 */
export const checkRole = async (channelRaw: string, userRaw: string, role: "mod" | "vip"): Promise<{ found: boolean; entry?: TvEntry; list: RoleList; } | null> => {
	const list = await getChannelRoles(channelRaw, role);
	if (!list) {
		return null;
	}

	const user = userRaw.replace(/^[@#]+/, "").toLowerCase();
	let entry = list.entries.find(i => i.login.toLowerCase() === user);
	if (!entry || !entry.grantedAt) {
		const grantedAt = await fetchRoleGrant(list.channel, user, role).catch(() => null);
		if (grantedAt) {
			entry = { ...(entry ?? { login: user }), grantedAt };
		}
	}

	return { found: Boolean(entry), entry, list };
};
