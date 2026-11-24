/**
 * Selbsttest-Logik (rein): Bewertung von Command-Antworten und Alarm-Zustand je Command. Aus dem Live-Bot
 * (ninou2: "internally test the commands and report to alex if any broken"; Anlass: !vod war tagelang kaputt).
 */
export const PROBES: readonly { command: string; args: string[]; }[] = [
	{ command: "id", args: ["alexmoderat"] },
	{ command: "accountage", args: ["alexmoderat"] },
	{ command: "followers", args: ["alexmoderat"] },
	{ command: "followage", args: ["alexmoderat", "ninou2"] },
	{ command: "lastlive", args: ["ninou2"] },
	{ command: "hoursstreamed", args: ["ninou2"] },
	{ command: "mods", args: ["alexmoderat"] },
	{ command: "isdown", args: ["twitch.tv"] }
];

export const FAILURES_BEFORE_ALERT = 2;
export const REPEAT = 24 * 60 * 60 * 1000;
const FAILURE_TEXT = /\b(failed to|could not|couldn't|something went wrong|unexpected error|not available|unauthori[sz]ed|invalid token)\b/i;

export type ProbeState = { failures: number; alerting: boolean; lastAlertAt: number; };

/** Pro Command: erst nach 2 Fehlschlaegen in Folge melden, taeglich erinnern, einmal entwarnen */
export const evaluate = (state: ProbeState, healthy: boolean, now: number): "alert" | "repeat" | "recover" | null => {
	if (healthy) {
		const wasAlerting = state.alerting;
		state.failures = 0;
		state.alerting = false;
		state.lastAlertAt = 0;
		return (wasAlerting) ? "recover" : null;
	}

	state.failures++;
	if (state.failures < FAILURES_BEFORE_ALERT) {
		return null;
	}
	else if (!state.alerting) {
		state.alerting = true;
		state.lastAlertAt = now;
		return "alert";
	}
	else if (now - state.lastAlertAt >= REPEAT) {
		state.lastAlertAt = now;
		return "repeat";
	}

	return null;
};

/** Bewertet das Ergebnis eines Commands: leer = ok, sonst der Grund */
export const judge = (result: { success?: boolean; reply?: string | null; } | null | undefined, replies: string[]): string => {
	const text = [...replies, result?.reply].filter((i): i is string => typeof i === "string").join(" ");
	if (!text.trim()) {
		return "keine Antwort";
	}

	return (FAILURE_TEXT.test(text)) ? `Fehlerantwort: ${text.slice(0, 120)}` : "";
};
