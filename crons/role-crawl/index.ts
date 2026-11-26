import { setTimeout as sleep } from "node:timers/promises";
import { defineCron } from "../../classes/cron.ts";
import { getBanStatusBatch, gqlCrawlRaw, gqlPublic } from "../../utils/twitch-gql.ts";
import {
	MAX_FAILURES, ROLE_FIELDS, backoffMs, buildBatchQuery, buildIdQuery, renamedTo, connectionFields, formatMissing, formatProgress, formatRole, isLogin, isRejection,
	nextCursor, toMembers, type CrawlUser, type Member, type Role, type RoleChange, type RoleConnection
} from "../../utils/role-crawl.ts";

/**
 * Eigener Rollen-Bestand (alexmoderat, 26.11.2026: "wieder anfangen", "Alle 27.600"): alle bekannten Channels, aelteste
 * zuerst, 10 je Abfrage und alle 10 Sekunden eine - ein Durchlauf dauert rund 8 Stunden, danach ist ein Channel erst nach
 * RECRAWL_DAYS wieder dran. Quelle ist Twitch-GQL mit TWITCH_CRAWL_TOKEN (Mod-Listen gibt es anonym nicht).
 * Not-Stopp: lehnt Twitch das Token ab, steht der Crawler bis zum Neustart; andere Fehler pausieren immer laenger.
 * Ganz abschalten: "role-crawl" in config modules.crons.blacklist.
 */
const BATCH_SIZE = 10;
const RECRAWL_DAYS = 7;
const MAX_PAGES = 100; // je Liste, = 10.000 Eintraege
const PAGE_DELAY_MS = 1000;
const OWN_CHANNELS_EVERY_MS = 60 * 60_000;
/** Fortschritt in der Konsole (alexmoderat, 26.11.2026: "dass ich das in der Konsole sehe") */
const LOG_EVERY_MS = 60_000;

let failures = 0;
let pausedUntil = 0;
let stopped = false;
let ownChannelsAt = 0;
const totals = { channels: 0, missing: 0, renamed: 0, entries: 0, removed: 0, incomplete: 0 };
let loggedAt = 0;
let loggedChannels = 0;

const logProgress = async () => {
	const done = totals.channels + totals.missing + totals.renamed;
	if (done === loggedChannels || Date.now() - loggedAt < LOG_EVERY_MS) {
		return;
	}

	loggedAt = Date.now();
	loggedChannels = done;
	const [{ open, total }] = await core.Query.raw(`
		SELECT SUM(Last_Crawled IS NULL OR Last_Crawled < UTC_TIMESTAMP(3) - INTERVAL ${RECRAWL_DAYS} DAY) AS open, COUNT(*) AS total
		FROM selfbot2_data.Role_Crawl_Channel
	`) as { open: number | string; total: number | bigint; }[];

	console.log(formatProgress({ open: Number(open), total: Number(total), ...totals }, new Date()));
};

const quote = (value: string | null) => (value === null) ? "NULL" : `'${core.Query.escapeString(value)}'`;
const sqlDate = (value: string | null) => {
	const date = (value) ? new Date(value) : null;
	return (date && !Number.isNaN(date.getTime())) ? quote(date.toISOString().slice(0, 23).replace("T", " ")) : "NULL";
};

/** Fehler, bei dem der ganze Lauf nichts taugt (keine Daten oder Ablehnung) */
class CrawlError extends Error {
	readonly rejected: boolean;
	constructor (statusCode: number, messages: string[]) {
		super(`HTTP ${statusCode}: ${messages.slice(0, 3).join("; ") || "keine Daten"}`);
		this.rejected = isRejection(statusCode, messages);
	}
}

const request = async <T>(query: string) => {
	const response = await gqlCrawlRaw<T>({ query });
	const messages = response.errors.map(i => i.message ?? "GQL error");
	// Fehler ohne Pfad gelten der ganzen Abfrage, Fehler mit Pfad nur einem Channel
	if (response.statusCode !== 200 || !response.data || isRejection(response.statusCode, messages) || response.errors.some(i => !i.path?.length)) {
		throw new CrawlError(response.statusCode, messages);
	}

	return { data: response.data, failed: new Set(response.errors.map(i => String(i.path?.[0]))) };
};

/** Restliche Seiten einer Liste; complete = false, wenn nicht alles kam (dann wird nichts als entfernt markiert) */
const collect = async (login: string, role: Role, first: NonNullable<RoleConnection>) => {
	const members: Member[] = toMembers(first.edges ?? []);
	let cursor = nextCursor(first);
	for (let page = 1; cursor && page < MAX_PAGES; page++) {
		await sleep(PAGE_DELAY_MS);
		const { data, failed } = await request<{ user?: CrawlUser; }>(`{ user(login: ${JSON.stringify(login)}) { ${connectionFields(role, cursor)} } }`);
		const connection = data.user?.[ROLE_FIELDS[role]];
		if (!connection || failed.size > 0) {
			return { members, complete: false };
		}

		members.push(...toMembers(connection.edges ?? []));
		cursor = nextCursor(connection);
	}

	return { members, complete: cursor === undefined };
};

const store = async (channel: string, role: Role, members: Member[], complete: boolean, startedAt: string): Promise<RoleChange> => {
	const rows = await core.Query.raw(`
		SELECT User_Login FROM selfbot2_data.Role_Entry
		WHERE Channel_Login = ${quote(channel)} AND Role = '${role}' AND Removed_At IS NULL
	`) as { User_Login: string; }[];
	const before = new Set(rows.map(i => i.User_Login.toLowerCase()));
	const current = new Set(members.map(i => i.login));
	const change = {
		count: current.size,
		added: [...current].filter(i => !before.has(i)),
		removed: (complete) ? [...before].filter(i => !current.has(i)) : [],
		complete
	};

	for (let i = 0; i < members.length; i += 500) {
		const values = members.slice(i, i + 500)
			.map(m => `(${quote(channel)}, '${role}', ${quote(m.login)}, ${quote(m.id)}, ${sqlDate(m.grantedAt)}, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`);

		await core.Query.raw(`
			INSERT INTO selfbot2_data.Role_Entry (Channel_Login, Role, User_Login, User_ID, Granted_At, First_Seen, Last_Seen)
			VALUES ${values.join(", ")}
			ON DUPLICATE KEY UPDATE
				User_ID = COALESCE(VALUES(User_ID), User_ID), Granted_At = COALESCE(VALUES(Granted_At), Granted_At),
				Last_Seen = VALUES(Last_Seen), Removed_At = NULL
		`);
	}

	totals.entries += members.length;
	if (complete) {
		const result = await core.Query.raw(`
			UPDATE selfbot2_data.Role_Entry SET Removed_At = UTC_TIMESTAMP(3)
			WHERE Channel_Login = ${quote(channel)} AND Role = '${role}' AND Removed_At IS NULL AND Last_Seen < '${startedAt}'
		`) as { affectedRows?: number; };
		totals.removed += result.affectedRows ?? 0;
	}

	return change;
};

const markCrawled = (login: string, id: string | null, missing: boolean) => core.Query.raw(`
	UPDATE selfbot2_data.Role_Crawl_Channel
	SET Last_Crawled = UTC_TIMESTAMP(3), Twitch_ID = COALESCE(${quote(id)}, Twitch_ID), Missing = ${Number(missing)}
	WHERE Login = ${quote(login)}
`);

/** Gespeicherte Mods/VIPs ziehen zum neuen Namen mit; der ist ohne Last_Crawled bald dran */
const renameChannel = async (oldLogin: string, newLogin: string, id: string) => {
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Role_Crawl_Channel (Login, Twitch_ID) VALUES (${quote(newLogin)}, ${quote(id)})
		ON DUPLICATE KEY UPDATE Twitch_ID = VALUES(Twitch_ID), Last_Crawled = NULL, Missing = 0
	`);
	// IGNORE: was es unter dem neuen Namen schon gibt, bleibt; der Rest unter dem alten Namen ist dann doppelt
	await core.Query.raw(`UPDATE IGNORE selfbot2_data.Role_Entry SET Channel_Login = ${quote(newLogin)} WHERE Channel_Login = ${quote(oldLogin)}`);
	await core.Query.raw(`DELETE FROM selfbot2_data.Role_Entry WHERE Channel_Login = ${quote(oldLogin)}`);
	await core.Query.raw(`DELETE FROM selfbot2_data.Role_Crawl_Channel WHERE Login = ${quote(oldLogin)}`);
};

/** Neue Namen nicht gefundener Channels ueber ihre ID (anonyme Abfrage); schlaegt sie fehl, gelten sie als nicht gefunden */
const findRenamed = async (channels: readonly { login: string; id: string; }[]) => {
	const renamed = new Map<string, string>();
	if (channels.length === 0) {
		return renamed;
	}

	const data = await gqlPublic<Record<string, { login?: string; } | null>>(buildIdQuery(channels.map(i => i.id))).catch(() => null);
	for (const [index, { login }] of channels.entries()) {
		const newLogin = renamedTo(login, data?.[`r${index}`]);
		if (newLogin) {
			renamed.set(login, newLogin);
		}
	}

	return renamed;
};

/** Channels des Bots gehoeren immer dazu; neue sind ohne Last_Crawled als erste dran */
const addOwnChannels = async () => {
	const platform = sb.Platform.getAsserted("twitch");
	const logins = sb.Channel.getJoinableForPlatform(platform).map(i => i.Name.toLowerCase()).filter(isLogin);
	if (logins.length > 0) {
		await core.Query.raw(`INSERT IGNORE INTO selfbot2_data.Role_Crawl_Channel (Login) VALUES ${logins.map(i => `(${quote(i)})`).join(", ")}`);
	}
};

export const crawlBatch = async () => {
	const rows = await core.Query.raw(`
		SELECT Login, Twitch_ID FROM selfbot2_data.Role_Crawl_Channel
		WHERE Last_Crawled IS NULL OR Last_Crawled < UTC_TIMESTAMP(3) - INTERVAL ${RECRAWL_DAYS} DAY
		ORDER BY Last_Crawled ASC LIMIT ${BATCH_SIZE}
	`) as { Login: string; Twitch_ID: string | null; }[];
	const ids = new Map(rows.map(i => [i.Login, i.Twitch_ID]));

	const logins: string[] = [];
	for (const { Login } of rows) {
		if (isLogin(Login)) {
			logins.push(Login);
		}
		else {
			await markCrawled(Login, null, true);
		}
	}
	if (logins.length === 0) {
		return 0;
	}

	const [{ now }] = await core.Query.raw("SELECT CAST(UTC_TIMESTAMP(3) AS CHAR) AS now") as { now: string; }[];
	const { data, failed } = await request<Record<string, CrawlUser>>(buildBatchQuery(logins));

	const missing: string[] = [];
	for (const [index, login] of logins.entries()) {
		const alias = `c${index}`;
		const user = data[alias];
		if (!user) {
			// Mit Fehler zu diesem Channel ist unklar, ob es ihn gibt - dann nicht als verschwunden markieren
			if (failed.has(alias)) {
				await markCrawled(login, null, false);
				totals.missing++;
				console.log(`[role-crawl] #${login}: Fehler bei Twitch, spaeter wieder`);
			}
			else {
				missing.push(login);
			}
			continue;
		}

		const summary: string[] = [];
		for (const role of ["mod", "vip"] as const) {
			const connection = user[ROLE_FIELDS[role]];
			if (!connection) {
				continue;
			}

			const { members, complete } = await collect(login, role, connection);
			totals.incomplete += Number(!complete);
			summary.push(formatRole(role, await store(login, role, members, complete && !failed.has(alias), now)));
		}
		console.log(`[role-crawl] #${login}: ${summary.join(", ") || "keine Listen"}`);

		await markCrawled(login, user.id ?? null, false);
		totals.channels++;
	}

	const renamed = await findRenamed(missing.flatMap(login => {
		const id = ids.get(login);
		return (id && /^\d+$/.test(id)) ? [{ login, id }] : [];
	}));
	for (const [login, newLogin] of renamed) {
		await renameChannel(login, newLogin, ids.get(login) as string);
		totals.renamed++;
		console.log(`[role-crawl] #${login}: umbenannt in #${newLogin}`);
	}

	const gone = missing.filter(i => !renamed.has(i));
	if (gone.length > 0) {
		// Sperrgrund nur fuer die Ausgabe (anonyme Abfrage); schlaegt sie fehl, laeuft der Crawl trotzdem weiter
		const status = await getBanStatusBatch(gone).catch(() => null);
		for (const login of gone) {
			await markCrawled(login, null, true);
			totals.missing++;
			console.log(`[role-crawl] #${login}: ${formatMissing(status?.get(login))}`);
		}
	}

	return logins.length;
};

export default defineCron({
	name: "role-crawl",
	expression: "*/10 * * * * *",
	description: "Crawls the moderator and VIP lists of all known channels from Twitch, oldest first.",
	code: async function roleCrawl () {
		if (stopped || Date.now() < pausedUntil || !process.env.TWITCH_CRAWL_TOKEN) {
			return;
		}

		try {
			if (Date.now() - ownChannelsAt > OWN_CHANNELS_EVERY_MS) {
				ownChannelsAt = Date.now();
				await addOwnChannels();
			}

			await crawlBatch();
			failures = 0;
		}
		catch (e) {
			failures++;
			const reason = (e instanceof Error) ? e.message : String(e);
			if ((e instanceof CrawlError && e.rejected) || failures >= MAX_FAILURES) {
				stopped = true;
				console.warn(`[role-crawl] GESTOPPT bis zum Neustart: ${reason}`);
			}
			else {
				pausedUntil = Date.now() + backoffMs(failures);
				console.warn(`[role-crawl] Fehler ${failures}/${MAX_FAILURES}, Pause ${backoffMs(failures) / 60_000} min: ${reason}`);
			}
		}

		await logProgress().catch((e: unknown) => console.warn("[role-crawl] Fortschritt nicht abrufbar", e));
	}
});
