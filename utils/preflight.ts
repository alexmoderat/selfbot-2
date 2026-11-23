/**
 * Reine Pruefungen fuer scripts/preflight.ts (Umstieg), ohne Netzwerk und DB testbar.
 */
export const REQUIRED_USER_SCOPES = [
	"chat:read", "chat:edit", "user:manage:whispers", "moderator:read:followers", "moderator:manage:banned_users",
	"moderator:manage:chat_messages", "moderator:manage:automod", "moderator:manage:suspicious_users", "channel:moderate",
	"channel:manage:broadcast", "user:read:chat", "user:write:chat"
] as const;

export type Check = { name: string; status: "ok" | "warn" | "fail"; detail: string; };

/** Fehlende Pflicht-Variablen der .env; Token entweder fest (TWITCH_USER_TOKEN) oder per Refresh (Client-ID, Secret, Refresh-Token) */
export const missingEnv = (env: Record<string, string | undefined>) => {
	const missing: string[] = [];
	for (const key of ["MARIA_USER", "MARIA_PASSWORD", "MARIA_HOST", "REDIS_HOST"]) {
		if (!env[key]) {
			missing.push(key);
		}
	}

	const fixed = Boolean(env.TWITCH_USER_TOKEN) && Boolean(env.TWITCH_USER_CLIENT_ID ?? env.TWITCH_CLIENT_ID);
	const refresh = Boolean(env.TWITCH_CLIENT_ID) && Boolean(env.TWITCH_CLIENT_SECRET) && Boolean(env.TWITCH_REFRESH_TOKEN);
	if (!fixed && !refresh) {
		missing.push("TWITCH_USER_TOKEN + TWITCH_USER_CLIENT_ID (oder TWITCH_CLIENT_ID + TWITCH_CLIENT_SECRET + TWITCH_REFRESH_TOKEN)");
	}

	return missing;
};

/** Welche der geforderten Scopes fehlen dem Token? */
export const missingScopes = (granted: readonly string[], required: readonly string[] = REQUIRED_USER_SCOPES) => required.filter(i => !granted.includes(i));

/** Zusammenfassung der Channel-Modes fuer die Anzeige: "Inactive 365" */
export const modeSummary = (rows: readonly { Mode: string; Count: number | bigint; }[]) => (
	rows.map(i => `${i.Mode} ${Number(i.Count)}`).join(", ") || "keine Channels"
);

/** IRC-Join-Dauer bei 20 Joins je 10 s (default-Limit), in Minuten aufgerundet */
export const joinMinutes = (channels: number, rateLimits: "default" | "knownBot" | "verifiedBot") => {
	const perTenSeconds = { default: 20, knownBot: 20, verifiedBot: 200 }[rateLimits];
	return Math.ceil((Math.ceil(channels / perTenSeconds) * 10) / 60);
};

export const worst = (checks: readonly Check[]): Check["status"] => (
	checks.some(i => i.status === "fail") ? "fail" : checks.some(i => i.status === "warn") ? "warn" : "ok"
);
