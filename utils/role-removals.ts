// Reine Helfer fuer entfernte Mods aus dem roles.tv-Protokoll (/api/logs), die der Crawler nachpruefen soll.

import { isLogin } from "./role-crawl.ts";

export type TvLogEntry = {
	action?: string; role?: string; date?: string;
	user?: { login?: string; } | null;
	channel?: { login?: string; isBanned?: boolean; } | null;
};

/** removedAt in UTC als "YYYY-MM-DD HH:mm:ss.fff", so wie die DB speichert */
export type Removal = { channel: string; user: string; removedAt: string; };

const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/;

export const toUtcStamp = (date: Date) => date.toISOString().slice(0, 23).replace("T", " ");

/** Entfernte Mods; gebannte Channels bleiben weg, die kann der Crawler ohnehin nicht lesen */
export const parseRemovals = (entries: readonly TvLogEntry[]): Removal[] => entries.flatMap(entry => {
	const channel = entry.channel?.login?.toLowerCase();
	const user = entry.user?.login?.toLowerCase();
	if (entry.action !== "REMOVED" || entry.role !== "MODERATOR" || entry.channel?.isBanned || !channel || !user || !entry.date) {
		return [];
	}

	return (isLogin(channel) && isLogin(user) && DATE.test(entry.date))
		? [{ channel, user, removedAt: entry.date.slice(0, 23) }]
		: [];
});

/** Das Protokoll ist nach Datum sortiert, neueste zuerst: weiterblaettern, bis eine Seite vor since endet */
export const reachedSince = (entries: readonly TvLogEntry[], since: Date) => {
	const oldest = entries.at(-1)?.date;
	return !oldest || oldest.slice(0, 23) < toUtcStamp(since);
};
