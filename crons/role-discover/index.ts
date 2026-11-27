import { defineCron } from "../../classes/cron.ts";
import { pickNewChannels, type Candidate, type LiveStream } from "../../utils/role-crawl.ts";
import { parseSightings, pickFromFirehose, rankUnknown, roleKey, type QueueState, type Sighting } from "../../utils/role-firehose.ts";

/**
 * Neue Channels fuer den Rollen-Crawler (alexmoderat, 26.11.2026: "brauchen eigentlich mehr channels"). Zuerst kurz die
 * CatQuery-Firehose mitlesen (alexmoderat, 27.11.2026: "Ja, einbauen"): eingereiht werden nur Channels, in denen jemand mit
 * Mod-/VIP-Badge schreibt, den der Bestand dort nicht kennt. Die Rolle selbst traegt erst der Crawler ein. Was dann noch
 * fehlt (Firehose voll oder weg), kommt wie bisher aus den Live-Streams aller Sprachen.
 * Ungelesene sind im Crawler zuerst dran, deshalb wird nur bis MAX_UNREAD aufgefuellt (hoechstens rund 21.600 am Tag) -
 * das begrenzt die Abfragen ueber das Crawl-Konto. Steht der Crawler, kommt nichts nach.
 * Ganz abschalten: "role-discover" in config modules.crons.blacklist.
 */
const MAX_UNREAD = 150;
/** Je Lauf, 100 Streams pro Seite (nach Zuschauern sortiert) */
const MAX_PAGES = 200;

const FIREHOSE_URL = "wss://firehose.catquery.com/firehose";
/** 10 s sind rund 20.000 Nachrichten - weit mehr Kandidaten, als ein Lauf braucht */
const FIREHOSE_LISTEN_MS = 10_000;
const FIREHOSE_CONNECT_MS = 10_000;
/** Ein gelesener Channel wird fuer ein unbekanntes Badge fruehestens nach einem Tag wieder vorgezogen */
const RECHECK_HOURS = 24;
const LOOKUP_CHUNK = 500;

type StreamPage = { data?: LiveStream[]; pagination?: { cursor?: string; }; };

const quote = (value: string | null) => (value === null) ? "NULL" : `'${core.Query.escapeString(value)}'`;

/** Welche dieser Logins schon in der Warteschlange stehen */
const knownLogins = async (logins: string[]) => {
	if (logins.length === 0) {
		return new Set<string>();
	}

	const rows = await core.Query.raw(`
		SELECT Login FROM selfbot2_data.Role_Crawl_Channel WHERE Login IN (${logins.map(i => quote(i)).join(", ")})
	`) as { Login: string; }[];

	return new Set(rows.map(i => i.Login.toLowerCase()));
};

const chunks = <T>(list: readonly T[]) => Array.from(
	{ length: Math.ceil(list.length / LOOKUP_CHUNK) },
	(_, i) => list.slice(i * LOOKUP_CHUNK, (i + 1) * LOOKUP_CHUNK)
);

/** Einmal kurz mitlesen, ohne Wiederverbinden; gesammelt werden nur Rollen-Badges, ohne Doppelte */
const listenFirehose = () => new Promise<Sighting[]>(resolve => {
	const seen = new Map<string, Sighting>();
	const socket = new WebSocket(FIREHOSE_URL);
	let done = false;
	const finish = (problem?: string) => {
		if (done) {
			return;
		}

		done = true;
		clearTimeout(timer);
		socket.close();
		if (problem) {
			console.warn(`[role-discover] Firehose: ${problem}`);
		}
		resolve([...seen.values()]);
	};

	let timer = setTimeout(() => finish("keine Verbindung"), FIREHOSE_CONNECT_MS);
	socket.addEventListener("open", () => {
		clearTimeout(timer);
		timer = setTimeout(() => finish(), FIREHOSE_LISTEN_MS);
	});
	socket.addEventListener("message", event => {
		for (const sighting of parseSightings(String(event.data))) {
			seen.set(roleKey(sighting), sighting);
		}
	});
	// 1008 = keine freien Plaetze
	socket.addEventListener("close", event => finish(`Verbindung beendet (${event.code} ${event.reason})`));
	socket.addEventListener("error", () => finish("Verbindungsfehler"));
});

/** OR statt (a, b, c) IN (...): nur so sucht MariaDB ueber den ganzen Schluessel (0,1 s statt 10 s je Paket) */
const knownRoles = async (sightings: readonly Sighting[]) => {
	const known = new Set<string>();
	for (const chunk of chunks(sightings)) {
		const rows = await core.Query.raw(`
			SELECT Channel_Login, Role, User_Login FROM selfbot2_data.Role_Entry
			WHERE Removed_At IS NULL AND (${chunk.map(i => `(Channel_Login = ${quote(i.channel)} AND Role = '${i.role}' AND User_Login = ${quote(i.user)})`).join(" OR ")})
		`) as { Channel_Login: string; Role: Sighting["role"]; User_Login: string; }[];

		for (const row of rows) {
			known.add(roleKey({ channel: row.Channel_Login.toLowerCase(), role: row.Role, user: row.User_Login.toLowerCase() }));
		}
	}

	return known;
};

const queueStates = async (logins: readonly string[]) => {
	const states = new Map<string, QueueState>();
	for (const chunk of chunks(logins)) {
		const rows = await core.Query.raw(`
			SELECT Login, COALESCE(Last_Crawled < UTC_TIMESTAMP(3) - INTERVAL ${RECHECK_HOURS} HOUR, 0) AS stale
			FROM selfbot2_data.Role_Crawl_Channel WHERE Login IN (${chunk.map(i => quote(i)).join(", ")})
		`) as { Login: string; stale: number | string | bigint; }[];

		for (const row of rows) {
			states.set(row.Login.toLowerCase(), (Number(row.stale)) ? "recheck" : "wait");
		}
	}

	return states;
};

const insertChannels = async (channels: readonly Candidate[]) => {
	if (channels.length > 0) {
		await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Role_Crawl_Channel (Login, Twitch_ID)
			VALUES ${channels.map(i => `(${quote(i.login)}, ${quote(i.id)})`).join(", ")}
		`);
	}
};

/** Bis zu room Channels aus der Firehose einreihen; gelesene gelten wieder als ungelesen */
export const discoverFromFirehose = async (room: number) => {
	const sightings = await listenFirehose();
	const ranked = rankUnknown(sightings, await knownRoles(sightings));
	const { fresh, recheck } = pickFromFirehose(ranked, await queueStates(ranked.map(i => i.login)), room);

	await insertChannels(fresh);
	if (recheck.length > 0) {
		await core.Query.raw(`
			UPDATE selfbot2_data.Role_Crawl_Channel SET Last_Crawled = NULL
			WHERE Login IN (${recheck.map(i => quote(i)).join(", ")})
		`);
	}

	return { added: fresh.length, requeued: recheck.length };
};

const discoverFromStreams = async (wanted: number) => {
	let room = wanted;
	let added = 0;
	let after: string | undefined;
	for (let page = 0; page < MAX_PAGES && room > 0; page++) {
		const response = await core.Got.get("Helix")<StreamPage>({
			url: "streams",
			searchParams: { first: "100", ...((after) ? { after } : {}) }
		});
		if (!response.ok) {
			console.warn(`[role-discover] Helix antwortet mit HTTP ${response.statusCode}`);
			break;
		}

		const streams = response.body.data ?? [];
		const known = await knownLogins(pickNewChannels(streams, new Set(), streams.length).map(i => i.login));
		const channels = pickNewChannels(streams, known, room);
		await insertChannels(channels);
		added += channels.length;
		room -= channels.length;

		after = response.body.pagination?.cursor;
		if (!after || streams.length === 0) {
			break;
		}
	}

	return added;
};

export const discoverChannels = async () => {
	const [{ unread }] = await core.Query.raw(
		"SELECT COUNT(*) AS unread FROM selfbot2_data.Role_Crawl_Channel WHERE Last_Crawled IS NULL"
	) as { unread: number | bigint; }[];

	const room = MAX_UNREAD - Number(unread);
	if (room <= 0) {
		return { added: 0, requeued: 0, streams: 0 };
	}

	const firehose = await discoverFromFirehose(room).catch((e: unknown) => {
		console.warn("[role-discover] Firehose nicht nutzbar", e);
		return { added: 0, requeued: 0 };
	});
	const streams = await discoverFromStreams(room - firehose.added - firehose.requeued);
	return { ...firehose, streams };
};

export default defineCron({
	name: "role-discover",
	expression: "0 */10 * * * *",
	description: "Fills the role crawler queue from the CatQuery firehose, then from live streams.",
	code: async function roleDiscover () {
		if (!process.env.TWITCH_CRAWL_TOKEN) {
			return;
		}

		const { added, requeued, streams } = await discoverChannels();
		if (added + requeued + streams > 0) {
			console.log(`[role-discover] Warteschlange: ${added} neue und ${requeued} vorgezogene Channels aus der Firehose, ${streams} aus Live-Streams`);
		}
	}
});
