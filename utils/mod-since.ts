import { gqlAuth } from "./twitch-gql.ts";

/**
 * Seit wann jemand in einem Channel Mod ist (ninou2, 06.11.2026: "be great if could add the dates to when each channel
 * gave the mod"). Helix kennt kein Datum; GQL liefert es nur in der Mod-Liste des Channels (user.mods, edge.grantedAt)
 * und nur mit Login (TWITCH_WEB_TOKEN) - ein "moderatedChannels mit Datum" fuer das eigene Konto gibt es nicht.
 * Deshalb pro Channel die Mod-Liste durchblaettern, bis der Login auftaucht, und das Ergebnis zwischenspeichern.
 */
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const CONCURRENCY = 5;
const FOUND_EXPIRY = 30 * 864e5;
const MISSING_EXPIRY = 864e5;
const NOT_FOUND = "-";

type ModEdge = { cursor: string | null; grantedAt: string | null; node: { login: string; } | null; } | null;
type ModsPage = {
	user: null | {
		mods: null | { edges: ModEdge[]; pageInfo: { hasNextPage: boolean; }; };
	};
};

const cacheKey = (channel: string, mod: string) => `mod-since-${channel}-${mod}`;

/** grantedAt fuer den Login aus einer Seite, sonst null */
export const findGrant = (edges: readonly ModEdge[], login: string) => (
	edges.find(i => i?.node?.login === login)?.grantedAt ?? null
);

/**
 * grantedAt einer Rolle direkt aus der Mod-/VIP-Liste des Channels, ohne Cache. null = nicht in der Liste;
 * GQL-Fehler werfen. Auch fuer mc/vc, wenn roles.tv einen frisch vergebenen Mod noch nicht kennt
 * (alexmoderat, 06.11.2026: "sb mc pearxs jessekettle" -> "not a mod", PotatBotat: seit 18 Minuten Mod).
 */
export const fetchRoleGrant = async (channel: string, login: string, role: "mod" | "vip" = "mod"): Promise<string | null> => {
	const field = (role === "mod") ? "mods" : "vips";
	const target = login.toLowerCase();
	let cursor: string | null = null;
	for (let page = 0; page < MAX_PAGES; page++) {
		const after: string = (cursor) ? `, after: ${JSON.stringify(cursor)}` : "";
		const data: ModsPage = await gqlAuth<ModsPage>({
			query: `{ user(login: ${JSON.stringify(channel)}) { mods: ${field}(first: ${PAGE_SIZE}${after}) { edges { cursor grantedAt node { login } } pageInfo { hasNextPage } } } }`
		});

		const mods = data.user?.mods;
		if (!mods) {
			return null;
		}

		const grant = findGrant(mods.edges, target);
		if (grant) {
			return grant;
		}

		cursor = mods.edges.at(-1)?.cursor ?? null;
		if (!mods.pageInfo.hasNextPage || !cursor) {
			return null;
		}
	}

	return null;
};

/** Ein Channel: zuerst Cache, sonst GQL; Fehler ergeben null und werden nicht gespeichert */
export const getModSince = async (channel: string, mod: string): Promise<string | null> => {
	const key = cacheKey(channel, mod);
	const cached = await core.Cache.getByPrefix(key) as string | null;
	if (cached) {
		return (cached === NOT_FOUND) ? null : cached;
	}

	let grant: string | null;
	try {
		grant = await fetchRoleGrant(channel, mod);
	}
	catch {
		return null;
	}

	await core.Cache.setByPrefix(key, grant ?? NOT_FOUND, { expiry: (grant) ? FOUND_EXPIRY : MISSING_EXPIRY });
	return grant;
};

/** Viele Channels mit begrenzter Parallelitaet; Ergebnis Login -> grantedAt (oder null) */
export const getModSinceMany = async (channels: readonly string[], mod: string) => {
	const result = new Map<string, string | null>();
	let next = 0;
	const worker = async () => {
		while (next < channels.length) {
			const channel = channels[next++];
			result.set(channel, await getModSince(channel, mod));
		}
	};

	await Promise.all(Array.from({ length: Math.min(CONCURRENCY, channels.length) }, worker));
	return result;
};

/** Aelteste zuerst, ohne Datum ans Ende, sonst alphabetisch */
export const sortBySince = <T extends { login: string; since: string | null; }>(rows: readonly T[]) => [...rows].sort((a, b) => {
	if (a.since && b.since) {
		return a.since.localeCompare(b.since) || a.login.localeCompare(b.login);
	}

	return (a.since) ? -1 : (b.since) ? 1 : a.login.localeCompare(b.login);
});
