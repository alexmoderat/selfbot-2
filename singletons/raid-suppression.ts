// Gemeinsame Raid-Aussetzung fuer duplicate-spam und raid-protection, aus sb-v2s duplicate-spam
// (suppressChannel/isSuppressed): ein Twitch-Raid setzt beide Module kurz aus, Copy-Paste-Raidtrains sind normal.

export const RAID_SUPPRESS_DURATION = 30_000;
const suppressedUntil = new Map<number, number>();

export const suppressChannel = (channelId: number, duration: number = RAID_SUPPRESS_DURATION) => {
	suppressedUntil.set(channelId, Date.now() + duration);
};

export const isSuppressed = (channelId: number) => {
	const until = suppressedUntil.get(channelId);
	return Boolean(until && Date.now() < until);
};
