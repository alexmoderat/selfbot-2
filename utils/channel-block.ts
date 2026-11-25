/**
 * Welche Filter sperren alle Befehle eines Channels? Mit und ohne Platform - die aus dem alten Bot uebernommenen haben
 * Platform gesetzt, das Dashboard uebersah sie und zeigte "Commands allowed: Yes" (alexmoderat, 25.11.2026, #katiee0).
 */
type FilterLike = {
	Type: string; Channel: number | null; Command: string | null; User_Alias: number | null;
	Invocation: string | null; Platform: number | null;
};

export const isChannelBlock = (filter: FilterLike, channel: { ID: number; platformId: number; }) => (
	filter.Type === "Blacklist" && filter.Channel === channel.ID && filter.Command === null && filter.User_Alias === null
	&& filter.Invocation === null && (filter.Platform === null || filter.Platform === channel.platformId)
);

/** Was umzuschalten ist: sperren = ein Filter reicht (create, wenn es keinen gibt), freigeben = alle aktiven */
export const blockChanges = <T extends { Active: boolean | number; }>(existing: readonly T[], wanted: boolean): { toggle: T[]; create: boolean; } => {
	const active = existing.filter(i => Boolean(i.Active));
	if (!wanted) {
		return { toggle: active, create: false };
	}
	else if (active.length > 0) {
		return { toggle: [], create: false };
	}

	return (existing.length > 0) ? { toggle: [existing[0]], create: false } : { toggle: [], create: true };
};
