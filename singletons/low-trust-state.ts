// Zustand zu markierten Usern (Twitchs "Suspicious User Controls"), aus sb-v2s v2/singletons/low-trust.ts.
// Gefuellt vom Modul low-trust (PubSub low-trust-users); banphrase-filter und andere Module lesen mit.

/** User-IDs unter Beobachtung (ACTIVE_MONITORING oder RESTRICTED) */
export const suspiciousUsers = new Set<string>();
/** User-IDs mit RESTRICTED oder LIKELY_EVADER - Teilmenge von suspiciousUsers, ausser bei LIKELY_EVADER ohne Status */
export const banEvaders = new Set<string>();

export const isBanEvader = (userId: string) => banEvaders.has(String(userId));
export const isSuspicious = (userId: string) => suspiciousUsers.has(String(userId));

/**
 * Behandlungsstatus uebernehmen. Twitch liefert den Wert GROSSGESCHRIEBEN ("RESTRICTED" ...) -
 * in sb-v2 wurde frueher gegen Kleinschreibung verglichen, dadurch fiel jedes Event durch.
 * @returns was sich geaendert hat, fuers Log
 */
export const applyTreatment = (userId: string, status: string): "restricted" | "monitoring" | "cleared" | null => {
	const uid = String(userId);
	const st = String(status || "").toLowerCase();
	if (st === "restricted") {
		banEvaders.add(uid);
		suspiciousUsers.add(uid);
		return "restricted";
	}
	else if (st === "active_monitoring") {
		suspiciousUsers.add(uid);
		return "monitoring";
	}
	else if (st === "no_treatment") {
		suspiciousUsers.delete(uid);
		banEvaders.delete(uid);
		return "cleared";
	}

	return null;
};

/** LIKELY_EVADER aus der Ban-Evasion-Bewertung, auch ohne Behandlungsstatus */
export const markEvader = (userId: string) => {
	banEvaders.add(String(userId));
};

/** Nur fuer Tests */
export const _reset = () => {
	suspiciousUsers.clear();
	banEvaders.clear();
};
