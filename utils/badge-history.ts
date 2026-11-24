/**
 * Verlauf der gemeldeten globalen Badges/Emotes/Tweets im Cache (ninou2, 13.11.2026: "a way to trigger the bot to post the last 1
 * info he got from database ... up to 5"). Neueste zuerst, hoechstens KEEP Eintraege je Art. Dazu die schon gemeldeten Eintraege,
 * damit Tweet und Seite dasselbe Badge nicht doppelt melden: wer zuerst kommt, meldet.
 */
export type RecentKind = "badge" | "emote" | "tweet";
export type RecentEntry = { title: string; description?: string; how?: string; until?: string | null; link?: string; event?: string | null; at: string; };

export const KEEP = 20;
const TTL = 365 * 86_400_000;
const keyOf = (kind: RecentKind) => `badge-watch:recent:${kind}`;

const readList = async <T>(key: string): Promise<T[]> => {
	const stored = await core.Cache.getByPrefix(key).catch(() => null) as unknown;
	return (Array.isArray(stored)) ? stored as T[] : [];
};

/** entries vorne einsortieren (die zuletzt genannte ist die neueste) */
export const recordRecent = async (kind: RecentKind, entries: readonly Omit<RecentEntry, "at">[], at = new Date().toISOString()) => {
	if (entries.length === 0) {
		return;
	}

	const stored = await readList<RecentEntry>(keyOf(kind));
	const added = entries.map(i => ({ ...i, at })).reverse();
	await core.Cache.setByPrefix(keyOf(kind), [...added, ...stored].slice(0, KEEP), { expiry: TTL });
};

export const getRecent = async (kind: RecentKind, count: number) => (await readList<RecentEntry>(keyOf(kind))).slice(0, count);

const ANNOUNCED_KEY = "badge-watch:announced";
const ANNOUNCED_KEEP = 300;
const ANNOUNCED_TTL = 3 * 86_400_000;

export const wasAnnounced = async (key: string) => (await readList<string>(ANNOUNCED_KEY)).includes(key);

export const markAnnounced = async (key: string) => {
	const list = await readList<string>(ANNOUNCED_KEY);
	if (!list.includes(key)) {
		await core.Cache.setByPrefix(ANNOUNCED_KEY, [...list, key].slice(-ANNOUNCED_KEEP), { expiry: ANNOUNCED_TTL });
	}
};
