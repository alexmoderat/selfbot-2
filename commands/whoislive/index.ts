import { declare } from "../../classes/command.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { uploadToOwnHaste } from "../../utils/haste.ts";
import { formatListPage } from "../../utils/list-reply.ts";

/**
 * Welche der eigenen Channels gerade live sind, mit Laufzeit in vollen Stunden (ninou2, 07.11.2026: "make it a command",
 * "!whoislive !wil", "make it @ the streamers and beside their @ add for how long has been [2h]", "it show only the hours").
 * Laengste Streams zuerst. Passt die Liste nicht in eine Nachricht, kommt sie als Link (alexmoderat, 24.10.2026).
 */
const MESSAGE_LIMIT = 480;

export type LiveStream = { login: string; startedAt: string; viewers?: number; };

/**
 * "@ninou2 [2h]" - volle Stunden, abgerundet; unter einer Stunde Minuten, "[15m]" (ninou2, 07.11.2026: "but if the
 * streamer has been [less] than 1h it show the minutes", "only"); laengste zuerst
 */
export const formatLiveList = (streams: readonly LiveStream[], now = Date.now()) => [...streams]
	.map(i => ({ login: i.login, minutes: Math.max(0, Math.floor((now - new Date(i.startedAt).getTime()) / 6e4)) }))
	.sort((a, b) => b.minutes - a.minutes || a.login.localeCompare(b.login))
	.map(i => `@${i.login} [${(i.minutes < 60) ? `${i.minutes}m` : `${Math.floor(i.minutes / 60)}h`}]`);

/** ninou2, 07.11.2026: "make it like this : @alexmoderat [34h] // @pearsbott [17h] //", "might [be] cleaner" */
export const SEPARATOR = " // ";

export const liveHead = (count: number) => (count === 1) ? "1 channel with the bot is live! :" : `${count} channels with the bot are live! :`;

/** ninou2, 21.11.2026: "to add the total combine views the channels" -> "--- TOTAL Viewers : [167]" */
export const totalViewers = (streams: readonly LiveStream[]) => ` --- TOTAL Viewers : [${streams.reduce((sum, i) => sum + (i.viewers ?? 0), 0)}]`;

const fetchLiveStreams = async (ids: readonly string[]): Promise<LiveStream[]> => {
	const result: LiveStream[] = [];
	for (let i = 0; i < ids.length; i += 100) {
		const response = await core.Got.get("Helix")<{ data?: { user_login: string; started_at: string; viewer_count?: number; }[]; }>({
			url: "streams",
			searchParams: new URLSearchParams([...ids.slice(i, i + 100).map(id => ["user_id", id]), ["first", "100"]])
		});
		if (!response.ok) {
			throw new Error(`Helix streams: ${response.statusCode}`);
		}
		for (const stream of response.body.data ?? []) {
			result.push({ login: stream.user_login, startedAt: stream.started_at, viewers: stream.viewer_count ?? 0 });
		}
	}

	return result;
};

export default declare({
	Name: "whoislive",
	Aliases: ["wil"],
	Cooldown: 5000,
	Description: "Lists which of the bot's channels are live right now, with how many hours they've been live.",
	Usage: "whoislive",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function whoislive (context) {
		const display = context.displayName;
		const twitch = sb.Platform.getAsserted("twitch") as TwitchPlatform;
		const ids = sb.Channel.getJoinableForPlatform(twitch).map(i => i.Specific_ID).filter((i): i is string => Boolean(i));

		const streams = await fetchLiveStreams(ids);
		const items = formatLiveList(streams);
		if (items.length === 0) {
			return { reply: `@${display}, nobody is live right now.` };
		}

		// ninou2, 07.11.2026: "12 channels with the bot are live! :"
		const head = `@${display}, ${liveHead(items.length)} `;
		const total = totalViewers(streams);
		const inline = head + items.join(SEPARATOR) + total;
		if (inline.length <= MESSAGE_LIMIT) {
			return { reply: inline };
		}

		try {
			return { reply: head + await uploadToOwnHaste(formatListPage("Live channels", items)) + total };
		}
		catch {
			return { reply: `${inline.slice(0, MESSAGE_LIMIT - 1)}…` };
		}
	},
	Dynamic_Description: null
});
