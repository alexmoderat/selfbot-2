/**
 * Partner, Affiliates und zusammengerechnete Follower der Mod-Channels, wie bei PotatBotats #ml
 * (alexmoderat, 27.11.2026: "können wir das bei mir machen ?").
 * Ueber Helix: die oeffentliche GQL-Sammelabfrage liess followers.totalCount haeufig weg ("service error",
 * 27.11.2026: Summe schwankte zwischen 108.732 und 255.385).
 */
export type ModStats = { partners: number; affiliates: number; followers: number; };

// channels/followers geht nur je Channel
const PARALLEL = 10;
const USERS_PER_REQUEST = 100;
// ein Aufruf kostet je Channel einen Punkt im Helix-Limit (800 je Minute), das sich der Bot mit allem anderen teilt
const CACHE_MS = 10 * 60_000;

export const sumModStats = (broadcasterTypes: readonly string[], followerCounts: readonly number[]): ModStats => ({
	partners: broadcasterTypes.filter(type => type === "partner").length,
	affiliates: broadcasterTypes.filter(type => type === "affiliate").length,
	followers: followerCounts.reduce((sum, count) => sum + count, 0)
});

const amount = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${(count === 1) ? "" : "s"}`;

export const formatModStats = (stats: ModStats) => (
	`${amount(stats.partners, "partner")}, ${amount(stats.affiliates, "affiliate")}, ${amount(stats.followers, "total follower")}`
);

const fetchBroadcasterTypes = async (ids: readonly string[]): Promise<string[] | null> => {
	const types: string[] = [];
	for (let i = 0; i < ids.length; i += USERS_PER_REQUEST) {
		const query = new URLSearchParams(ids.slice(i, i + USERS_PER_REQUEST).map(id => ["id", id]));
		const response = await core.Got.get("Helix")<{ data: { broadcaster_type: string; }[]; }>({ url: "users", searchParams: query });
		if (!response.ok) {
			return null;
		}
		types.push(...response.body.data.map(user => user.broadcaster_type));
	}
	return types;
};

const fetchFollowerCount = async (id: string): Promise<number | null> => {
	const response = await core.Got.get("Helix")<{ total?: number; }>({
		url: "channels/followers",
		searchParams: { broadcaster_id: id, first: 1 }
	});
	return (response.ok && typeof response.body.total === "number") ? response.body.total : null;
};

let cached: { key: string; stats: ModStats; expires: number; } | null = null;

/** null, sobald eine Anfrage fehlt - nie eine Teilsumme als Gesamtzahl melden */
export const fetchModStats = async (channelIds: readonly string[]): Promise<ModStats | null> => {
	const key = [...channelIds].sort().join(",");
	if (cached && cached.key === key && cached.expires > Date.now()) {
		return cached.stats;
	}

	const types = await fetchBroadcasterTypes(channelIds);
	if (!types) {
		return null;
	}

	const followers: number[] = [];
	for (let i = 0; i < channelIds.length; i += PARALLEL) {
		const counts = await Promise.all(channelIds.slice(i, i + PARALLEL).map(fetchFollowerCount));
		for (const count of counts) {
			if (count === null) {
				return null;
			}
			followers.push(count);
		}
	}

	const stats = sumModStats(types, followers);
	cached = { key, stats, expires: Date.now() + CACHE_MS };
	return stats;
};
