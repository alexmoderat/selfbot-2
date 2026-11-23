// Live-Chatter-Suche fuer /v1/live-chatters, aus sb-v2s v2/utils/live-chatters.ts (rein, Abhaengigkeiten werden uebergeben)
/**
 * "Live-Chatter-Kandidaten" (Vorbild: CatQuerys /admin/live-chatter-candidates): wer von den
 * letzten Chattern eines Channels streamt gerade selbst? Die Datenquellen werden uebergeben,
 * damit die Logik ohne Datenbank und Netz testbar ist.
 */

export interface Chatter { username: string; userId: string | null; count: number }
export interface LiveStream { userId: string; login: string; game: string | null; viewers: number; startedAt: string | null; title: string | null }
export interface Monitored { monitored: boolean; reason: string | null }

export interface LiveChatterDeps {
	recentChatters(channel: string, minutes: number): Promise<{ chatters: Chatter[]; messages: number }>;
	/** Namen -> IDs fuer Chatter ohne user_id im Log */
	resolveIds(names: string[]): Promise<Record<string, string>>;
	/** Live-Streams zu den IDs (nur die, die live sind) */
	liveStreams(userIds: string[]): Promise<LiveStream[]>;
	monitored(login: string): Promise<Monitored | null>;
}

export interface Candidate {
	userId: string;
	username: string;
	channelUrl: string;
	messages: number;
	game: string | null;
	viewers: number;
	startedAt: string | null;
	monitored: boolean | null;
	reason: string | null;
}

export interface LiveChatterResult {
	channel: string;
	minutes: number;
	messagesScanned: number;
	uniqueChatters: number;
	candidates: Candidate[];
	usernames: string;
}

const MAX_RESOLVE = 200;
const MAX_MONITORED_LOOKUPS = 40;
const CONCURRENCY = 5;

async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
		while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
	}));
	return out;
}

export async function findLiveChatters(
	deps: LiveChatterDeps,
	channel: string,
	opts: { minutes?: number; onlyUnmonitored?: boolean } = {},
): Promise<LiveChatterResult> {
	const minutes = opts.minutes ?? 60;
	const ch = channel.replace(/^#+/, "").toLowerCase();
	const { chatters, messages } = await deps.recentChatters(ch, minutes);
	// der Channel selbst ist trivial "live" und kein Kandidat
	const others = chatters.filter(c => c.username.toLowerCase() !== ch);

	const ids = new Map<string, Chatter>();
	const missing: Chatter[] = [];
	for (const c of others) (c.userId ? ids.set(c.userId, c) : missing.push(c));
	if (missing.length) {
		const resolved = await deps.resolveIds(missing.slice(0, MAX_RESOLVE).map(c => c.username));
		for (const c of missing) {
			const id = resolved[c.username.toLowerCase()];
			if (id) ids.set(id, { ...c, userId: id });
		}
	}

	const streams = ids.size ? await deps.liveStreams([...ids.keys()]) : [];
	const live = streams.filter(s => ids.has(s.userId));

	// Reihenfolge: aktivste Chatter zuerst; CatQuery nur fuer die ersten MAX_MONITORED_LOOKUPS fragen
	live.sort((a, b) => (ids.get(b.userId)?.count ?? 0) - (ids.get(a.userId)?.count ?? 0));
	const status = await pool(live.slice(0, MAX_MONITORED_LOOKUPS), CONCURRENCY, s => deps.monitored(s.login).catch(() => null));

	let candidates: Candidate[] = live.map((s, i) => {
		const st = i < status.length ? status[i] : null;
		return {
			userId: s.userId,
			username: s.login,
			channelUrl: `https://www.twitch.tv/${s.login}`,
			messages: ids.get(s.userId)?.count ?? 0,
			game: s.game, viewers: s.viewers, startedAt: s.startedAt,
			monitored: st ? st.monitored : null,
			reason: st?.reason ?? null,
		};
	});
	if (opts.onlyUnmonitored) candidates = candidates.filter(c => c.monitored !== true);

	return {
		channel: ch, minutes, messagesScanned: messages, uniqueChatters: chatters.length,
		candidates, usernames: candidates.map(c => c.username).join(","),
	};
}
