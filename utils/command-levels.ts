/**
 * Rechte-Stufe je Command und Channel (ninou2, 29.10.2026: "so for all the commands you dont have the permissions levels
 * yet", "is there a way to make it streamer only options"). Ein Channel kann einen Command nur strenger stellen als er
 * ohnehin ist (everyone -> mods -> streamer), nie lockerer; Owner-Commands bleiben aussen vor.
 */
export type CommandLevel = "everyone" | "mod" | "streamer";
export type CommandLevelOverrides = Record<string, "mod" | "streamer">;

const RANK: Record<CommandLevel, number> = { everyone: 0, mod: 1, streamer: 2 };

export const parseLevel = (input: string | undefined): CommandLevel | null => {
	const value = input?.toLowerCase();
	if (!value) {
		return null;
	}
	else if (["everyone", "anyone", "all", "everybody"].includes(value)) {
		return "everyone";
	}
	else if (["mod", "mods", "moderator", "moderators"].includes(value)) {
		return "mod";
	}
	else if (["streamer", "broadcaster", "owner"].includes(value)) {
		return "streamer";
	}

	return null;
};

export const describeLevel = (level: CommandLevel) => ({ everyone: "everyone", mod: "mods and the streamer", streamer: "streamer only" })[level];

/** Was gilt: die eigene Stufe des Commands oder die strengere des Channels */
export const effectiveLevel = (own: CommandLevel, override: CommandLevel | null | undefined): CommandLevel => (
	(override && RANK[override] > RANK[own]) ? override : own
);

/** Neue Override-Tabelle; null = Stufe liegt unter der eigenen des Commands */
export const applyLevel = (overrides: CommandLevelOverrides, name: string, own: CommandLevel, level: CommandLevel): CommandLevelOverrides | null => {
	if (RANK[level] < RANK[own]) {
		return null;
	}

	const result = { ...overrides };
	if (level === own || level === "everyone") {
		delete result[name];
	}
	else {
		result[name] = level;
	}

	return result;
};

export const isLevelAllowed = (permissions: { administrator: boolean; channelOwner: boolean; moderator: boolean; }, level: CommandLevel) => {
	if (permissions.administrator || permissions.channelOwner || level === "everyone") {
		return true;
	}

	return level === "mod" && permissions.moderator;
};
