// Reine Helfer des Rollen-Crawlers (crons/role-crawl): Abfragen bauen, Antworten und Fehler bewerten.

export const PAGE_SIZE = 100;
export const ROLE_FIELDS = { mod: "mods", vip: "vips" } as const;
export type Role = keyof typeof ROLE_FIELDS;

export type RoleEdge = { cursor?: string | null; grantedAt?: string | null; node?: { id?: string | null; login?: string | null; } | null; } | null;
export type RoleConnection = { edges?: RoleEdge[]; pageInfo?: { hasNextPage?: boolean; }; } | null;
export type CrawlUser = { id?: string; mods?: RoleConnection; vips?: RoleConnection; } | null;

export type Member = { login: string; id: string | null; grantedAt: string | null; };

/** Nur gueltige Twitch-Logins kommen in eine Abfrage */
export const isLogin = (value: string) => /^[a-z0-9_]{1,25}$/.test(value);

export const connectionFields = (role: Role, after: string | null = null) => {
	const cursor = (after) ? `, after: ${JSON.stringify(after)}` : "";
	return `${ROLE_FIELDS[role]}(first: ${PAGE_SIZE}${cursor}) { edges { cursor grantedAt node { id login } } pageInfo { hasNextPage } }`;
};

/** Eine Abfrage fuer mehrere Channels (Aliase c0, c1 ...), erste Seite von Mods und VIPs */
export const buildBatchQuery = (logins: readonly string[]) => {
	const parts = logins.map((login, i) => `c${i}: user(login: ${JSON.stringify(login)}) { id ${connectionFields("mod")} ${connectionFields("vip")} }`);
	return `{ ${parts.join(" ")} }`;
};

export const toMembers = (edges: readonly RoleEdge[]): Member[] => edges.flatMap(edge => {
	const login = edge?.node?.login?.toLowerCase();
	return (login) ? [{ login, id: edge?.node?.id ?? null, grantedAt: edge?.grantedAt ?? null }] : [];
});

/** Cursor der naechsten Seite; undefined = fertig, null = es gaebe mehr, aber ohne Cursor (Liste unvollstaendig) */
export const nextCursor = (connection: NonNullable<RoleConnection>) => (
	(connection.pageInfo?.hasNextPage) ? connection.edges?.at(-1)?.cursor || null : undefined
);

/** Twitch lehnt das Token oder den Client ab: dann nicht weiter versuchen */
const REJECTED = /unauthenticated|unauthorized|integrity|forbidden|oauth token/i;

export const isRejection = (statusCode: number, messages: readonly string[]) => (
	statusCode === 401 || statusCode === 403 || messages.some(i => REJECTED.test(i))
);

export const MAX_FAILURES = 6;
/** Pause nach dem n-ten Fehler in Folge: 5, 10, 20, 40, 80 Minuten */
export const backoffMs = (failures: number) => 5 * 60_000 * (2 ** (Math.max(1, failures) - 1));
