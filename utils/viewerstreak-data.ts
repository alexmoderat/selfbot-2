import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { formatSharedDate, formatShortDate, topListHint } from "./tracking-format.ts";

/**
 * Letzter bekannter Watch-Streak eines Zuschauers im Channel (Command viewerstreak, "vs"), als Daten fuer die Variablen
 * {vs_*} der Custom Commands. vs_kind: nochannel | top | notfound | none | ok. Nur dort aufgezeichnet, wo der Bot ist.
 */
export type ViewerStreakData = {
	kind: "nochannel" | "top" | "notfound" | "none" | "ok";
	hint?: string;
	login?: string;
	channel?: string;
	value?: string;
	seen?: string;
	best?: string;
};

export const getViewerStreak = async (input: { userRaw?: string; channelName: string; channelId?: string | null; senderName?: string; }): Promise<ViewerStreakData> => {
	if (!input.channelId) {
		return { kind: "nochannel" };
	}

	const hint = topListHint(input.userRaw);
	if (hint) {
		return { kind: "top", hint };
	}

	const login = (input.userRaw ?? input.senderName ?? "").replace(/^@/, "").toLowerCase();
	const base = { login, channel: input.channelName };
	const user = await fetchTwitchUser(login).catch(() => null);
	if (!user) {
		return { ...base, kind: "notfound" };
	}

	const row = await sb.modules.channelStats.getWatchStreak(input.channelId, user.id);
	if (!row) {
		return { ...base, kind: "none" };
	}

	const best = (row.Best_Value && row.Best_Seen_At) ? ` [his longest streak ever was at > ${row.Best_Value} < on ${formatShortDate(row.Best_Seen_At)}]` : "";
	return { ...base, kind: "ok", value: String(row.Value), seen: formatSharedDate(row.Seen_At), best };
};
