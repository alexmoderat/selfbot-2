// Ring-Puffer fuer rohe Hermes-Events (Statusseite, Block 9), aus sb-v2 (v2/singletons/event-feed.ts)

const MAX_ENTRIES = 300;

export type RawEventEntry = {
	ts: number;
	prefix: string;
	channel: string;
	payload: unknown;
};

const entries: RawEventEntry[] = [];

export const push = (entry: RawEventEntry) => {
	entries.unshift(entry);
	if (entries.length > MAX_ENTRIES) {
		entries.length = MAX_ENTRIES;
	}
};

export const getRecent = (limit: number = MAX_ENTRIES) => entries.slice(0, limit);
