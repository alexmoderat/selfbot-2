import { setTimeout as sleep } from "node:timers/promises";
import { declare } from "../../classes/command.ts";
import { getTopChatters, getTopWatchtime, isKnownBot } from "../../singletons/channel-stats.ts";
import { formatHours, packLines } from "../../utils/tracking-format.ts";

/**
 * Rangliste Watchtime, Offline-Zeit oder Nachrichten im Channel (Bots ausgenommen, bis 50, ueber mehrere Nachrichten
 * statt Haste-Link - ninou2, 24.09.2026: "ohne hatebin"), aus sb-v2. Nachrichten zaehlt jetzt Message_Meta_User_Alias
 * (Supibot-Modell) statt eines GROUP BY ueber das ganze Log.
 */
const DEFAULT_COUNT = 10;
const MAX_COUNT = 50;
const FETCH_COUNT = 150; // vor dem Bot-Filter, damit danach noch genug uebrig bleiben
const MESSAGE_LIMIT = 480;
const SEND_DELAY = 400;

const withoutBots = async <T extends { name: string; }>(rows: readonly T[]) => {
	const result: T[] = [];
	for (const row of rows) {
		if (!await isKnownBot(row.name)) {
			result.push(row);
		}
	}

	return result;
};

export default declare({
	Name: "leaderboard",
	Aliases: ["lb", "top"],
	Cooldown: 3000,
	Description: `Top watchtime, offlinetime or messages leaderboard (bots excluded, up to ${MAX_COUNT}, split over several messages) for the current channel.`,
	Usage: `leaderboard [watchtime|offlinetime|messages] [1-${MAX_COUNT}]`,
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function leaderboard (context, statRaw, countRaw) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		// Erstes Argument darf schon die Zahl sein ("!top 25")
		const numberFirst = (statRaw !== undefined && /^\d+$/.test(statRaw));
		const stat = ((numberFirst) ? "watchtime" : (statRaw ?? "watchtime")).toLowerCase();
		const countArg = (numberFirst) ? statRaw : countRaw;
		const count = (countArg === undefined) ? DEFAULT_COUNT : Number(countArg);
		const usage = `@${display}, Usage: ${context.usedPrefix}${context.invocation} [watchtime|offlinetime|messages] [1-${MAX_COUNT}]`;
		if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
			return { reply: usage };
		}

		const isOffline = ["offlinetime", "offline", "ot"].includes(stat);
		const isWatch = ["watchtime", "watch", "wt"].includes(stat);
		const isMessages = ["messages", "message", "msgs", "chat", "chatting"].includes(stat);
		if (!isOffline && !isWatch && !isMessages) {
			return { reply: usage };
		}

		let label: string;
		let lines: string[];
		if (isMessages) {
			const rows = await withoutBots((await getTopChatters(channel, FETCH_COUNT)).map(i => ({ name: i.Name, count: Number(i.Count) })));
			if (rows.length === 0) {
				return { reply: `@${display}, no messages logged for #${channel.Name} yet.` };
			}

			label = "chatters";
			lines = rows.slice(0, count).map((r, i) => `${i + 1}. ${r.name} (${r.count.toLocaleString("en-US")})`);
		}
		else {
			const raw = await getTopWatchtime(channel, isOffline, FETCH_COUNT);
			const rows = (await withoutBots(raw.map(i => ({ name: i.Username, minutes: (isOffline) ? i.Offline_Minutes : i.Minutes })))).slice(0, count);
			if (rows.length === 0) {
				return { reply: `@${display}, no ${(isOffline) ? "offlinetime" : "watchtime"} recorded for #${channel.Name} yet.` };
			}

			label = (isOffline) ? "offlinetime" : "watchtime";
			lines = rows.map((r, i) => `${i + 1}. ${r.name} (${formatHours(r.minutes)})`);
		}

		const chunks = packLines(`@${display}, Top ${lines.length} ${label} in #${channel.Name}: `, lines, MESSAGE_LIMIT, ", ", false);
		if (chunks.length === 1) {
			return { reply: chunks[0] };
		}

		for (let i = 0; i < chunks.length; i++) {
			if (i > 0) {
				await sleep(SEND_DELAY);
			}
			await context.sendIntermediateMessage(chunks[i]);
		}

		return { reply: null };
	},
	Dynamic_Description: null
});
