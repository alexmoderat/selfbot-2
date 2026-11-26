import { defineCron } from "../../classes/cron.ts";
import { pickNewChannels, type LiveStream } from "../../utils/role-crawl.ts";

/**
 * Neue Channels fuer den Rollen-Crawler aus den deutschen Live-Streams (alexmoderat, 26.11.2026: "brauchen eigentlich
 * mehr channels"). Ungelesene sind im Crawler zuerst dran, deshalb wird nur bis MAX_UNREAD aufgefuellt (hoechstens
 * rund 21.600 am Tag) - so bleibt Zeit zum Auffrischen. Steht der Crawler, kommt nichts nach.
 * Ganz abschalten: "role-discover" in config modules.crons.blacklist.
 */
const LANGUAGE = "de";
const MAX_UNREAD = 150;
/** Je Lauf, 100 Streams pro Seite (nach Zuschauern sortiert) */
const MAX_PAGES = 60;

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

export const discoverChannels = async () => {
	const [{ unread }] = await core.Query.raw(
		"SELECT COUNT(*) AS unread FROM selfbot2_data.Role_Crawl_Channel WHERE Last_Crawled IS NULL"
	) as { unread: number | bigint; }[];

	let room = MAX_UNREAD - Number(unread);
	let added = 0;
	let after: string | undefined;
	for (let page = 0; page < MAX_PAGES && room > 0; page++) {
		const response = await core.Got.get("Helix")<StreamPage>({
			url: "streams",
			searchParams: { language: LANGUAGE, first: "100", ...((after) ? { after } : {}) }
		});
		if (!response.ok) {
			console.warn(`[role-discover] Helix antwortet mit HTTP ${response.statusCode}`);
			break;
		}

		const streams = response.body.data ?? [];
		const known = await knownLogins(pickNewChannels(streams, new Set(), streams.length).map(i => i.login));
		const channels = pickNewChannels(streams, known, room);
		if (channels.length > 0) {
			await core.Query.raw(`
				INSERT IGNORE INTO selfbot2_data.Role_Crawl_Channel (Login, Twitch_ID)
				VALUES ${channels.map(i => `(${quote(i.login)}, ${quote(i.id)})`).join(", ")}
			`);
			added += channels.length;
			room -= channels.length;
		}

		after = response.body.pagination?.cursor;
		if (!after || streams.length === 0) {
			break;
		}
	}

	return added;
};

export default defineCron({
	name: "role-discover",
	expression: "0 */10 * * * *",
	description: "Adds unknown channels from German live streams to the role crawler queue.",
	code: async function roleDiscover () {
		if (!process.env.TWITCH_CRAWL_TOKEN) {
			return;
		}

		const added = await discoverChannels();
		if (added > 0) {
			console.log(`[role-discover] ${added} neue Channels aus deutschen Live-Streams in der Warteschlange`);
		}
	}
});
