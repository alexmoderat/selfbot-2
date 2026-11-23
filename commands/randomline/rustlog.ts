import { SupiDate } from "supi-core";

// Wie Supibots commands/randomline/rustlog.ts: Rustlog-kompatible Log-Dienste. Standard ist der eigene justlog
// (gleiche API wie Rustlog), danach IVR. Nur fuer Channels ohne eigenes Zeilen-Log (Logging ohne "Lines").

const INSTANCES = [
	{ name: "justlog", url: process.env.JUSTLOG_URL || "http://127.0.0.1:8025" },
	{ name: "ivr", url: "https://logs.ivr.fi" }
] as const;
const CACHE_TTL = 60 * 60 * 1000;

type RandomLine = { success: true; text: string; username: string; date: SupiDate; };
type Failure = { success: false; reply: string; };
type MessageBody = { messages?: { text: string; username: string; timestamp: string; }[]; };

let channelCache: { at: number; map: Map<string, string>; } | null = null;

const getInstance = async (channelId: string): Promise<string | null> => {
	if (!channelCache || Date.now() - channelCache.at > CACHE_TTL) {
		const map = new Map<string, string>();
		for (const instance of [...INSTANCES].reverse()) { // justlog zuletzt -> gewinnt
			const response = await core.Got.get("Global")<{ channels?: { userID: string; }[]; }>({
				url: `${instance.url}/channels`,
				timeout: { request: 10_000 }
			}).catch(() => null);

			for (const channel of response?.body.channels ?? []) {
				map.set(channel.userID, instance.url);
			}
		}

		channelCache = { at: Date.now(), map };
	}

	return channelCache.map.get(channelId) ?? null;
};

export const isChannelSupported = async (channelId: string) => (await getInstance(channelId)) !== null;

const fetchRandom = async (path: string, channelId: string, notFound: string, optedOut: string): Promise<RandomLine | Failure> => {
	const url = await getInstance(channelId);
	if (!url) {
		return { success: false, reply: "Random lines are not available in this channel!" };
	}

	const response = await core.Got.get("Global")<MessageBody>({
		url: `${url}${path}`,
		searchParams: { json: "1" },
		timeout: { request: 10_000 }
	});

	if (response.statusCode === 403) {
		return { success: false, reply: optedOut };
	}
	else if (response.statusCode === 404) {
		return { success: false, reply: notFound };
	}
	else if (response.statusCode !== 200) {
		return { success: false, reply: `The channel logs are not available at the moment (status code ${response.statusCode})! Try again later.` };
	}

	const message = response.body.messages?.at(0);
	if (!message) {
		return { success: false, reply: `Couldn't fetch a random line! Try again in a little bit.` };
	}

	return { success: true, date: new SupiDate(message.timestamp), text: message.text, username: message.username };
};

export const fetchRandomChannelLine = (channelId: string) => fetchRandom(
	`/channelid/${channelId}/random`,
	channelId,
	"Could not load logs for that channel!",
	"This channel has opted out of having their messages logged via the third party log service!"
);

export const fetchRandomUserLine = (channelId: string, userId: string) => fetchRandom(
	`/channelid/${channelId}/userid/${userId}/random`,
	channelId,
	"Could not load logs for that user!",
	"This user has opted out of having their messages logged via the third party log service!"
);
