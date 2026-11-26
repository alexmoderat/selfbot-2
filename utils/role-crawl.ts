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

/** Abfrage ueber gespeicherte Twitch-IDs, um Umbenennungen zu finden (Aliase r0, r1 ...) */
export const buildIdQuery = (ids: readonly string[]) => `{ ${ids.map((id, i) => `r${i}: user(id: ${JSON.stringify(id)}) { login }`).join(" ")} }`;

/** Neuer Login zu einem nicht mehr gefundenen; null = ueber die ID unbekannt oder Name unveraendert */
export const renamedTo = (oldLogin: string, user: { login?: string | null; } | null | undefined) => {
	const login = user?.login?.toLowerCase();
	return (login && login !== oldLogin.toLowerCase() && isLogin(login)) ? login : null;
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

export type Progress = { open: number; total: number; channels: number; missing: number; renamed: number; entries: number; removed: number; incomplete: number; };

/** Eine Zeile fuer die Konsole, mit Uhrzeit (pm2-Logs haben keine); die Zaehler gelten seit dem Start */
export const formatProgress = (p: Progress, now: Date) => {
	const done = p.total - p.open;
	const percent = (p.total > 0) ? (done / p.total * 100).toFixed(1) : "0.0";
	return `[role-crawl] ${now.toISOString().slice(11, 19)} UTC · ${done}/${p.total} Channels (${percent} %) · seit Start: ${p.channels} gelesen, ${p.missing} nicht gefunden, ${p.renamed} umbenannt, ${p.entries} Mods/VIPs, ${p.removed} entfernt, ${p.incomplete} unvollstaendig`;
};

const MAX_NAMES = 10;

const nameList = (names: readonly string[]) => {
	const rest = names.length - MAX_NAMES;
	return `${names.slice(0, MAX_NAMES).join(", ")}${(rest > 0) ? ` und ${rest} weitere` : ""}`;
};

export type RoleChange = { count: number; added: string[]; removed: string[]; complete: boolean; };

/** "12 Mods (neu: a, b | weg: c)"; neu/weg im Vergleich zum eigenen Bestand */
export const formatRole = (role: Role, change: RoleChange) => {
	const changes = [
		...((change.added.length > 0) ? [`neu: ${nameList(change.added)}`] : []),
		...((change.removed.length > 0) ? [`weg: ${nameList(change.removed)}`] : [])
	];
	const label = (role === "mod") ? "Mods" : "VIPs";
	return `${change.count} ${label}${(change.complete) ? "" : " (unvollstaendig)"}${(changes.length > 0) ? ` (${changes.join(" | ")})` : ""}`;
};

const BAN_REASONS: Record<string, string> = {
	TOS_INDEFINITE: "gebannt (unbefristet)",
	TOS_TEMPORARY: "gebannt (befristet)",
	DMCA: "gebannt (DMCA)",
	DEACTIVATED: "deaktiviert",
	UNKNOWN: "nicht (mehr) vorhanden, Grund unbekannt"
};

/** Text zu einem Channel, den Twitch nicht mehr liefert; status undefined = Sperrstatus nicht abrufbar */
export const formatMissing = (status: { banned: boolean; banReason: string | null; } | undefined) => {
	if (!status?.banned) {
		return "keine Daten von Twitch";
	}

	const reason = status.banReason ?? "UNKNOWN";
	return BAN_REASONS[reason] ?? `gebannt (${reason})`;
};

export type LiveStream = { user_login?: string | null; user_id?: string | null; };
export type Candidate = { login: string; id: string | null; };

/** Gueltige, noch unbekannte Channels aus Live-Streams, ohne Doppelte und hoechstens limit */
export const pickNewChannels = (streams: readonly LiveStream[], known: ReadonlySet<string>, limit: number): Candidate[] => {
	const picked = new Map<string, Candidate>();
	for (const stream of streams) {
		if (picked.size >= limit) {
			break;
		}

		const login = stream.user_login?.toLowerCase();
		if (login && isLogin(login) && !known.has(login)) {
			picked.set(login, { login, id: stream.user_id ?? null });
		}
	}

	return [...picked.values()];
};
