import { parseDurationText } from "./duration.ts";

/**
 * Reine Timer-Logik (alexmoderat, 31.10.2026: "ja wir sollten mal timer adden", Anlass ninou2: Promo-Text
 * "each 4/6 hours"). Ohne DB/Netz, damit testbar - Speicherung in singletons/timers.ts, Versand in crons/timers.
 */
export const MIN_INTERVAL = 5 * 60_000;
export const MAX_INTERVAL = 7 * 86_400_000;
export const MAX_TIMERS_PER_CHANNEL = 10;
export const MAX_MESSAGE_LENGTH = 450;

export type TimerState = {
	Interval_Seconds: number;
	Online_Only: boolean;
	Enabled: boolean;
	Last_Sent: number | null;
};

/** "4h", "1h30m", "90m" -> ms, ausserhalb 5 min bis 7 Tage -> null */
export const parseTimerInterval = (input: string): number | null => {
	if (!/^(\d+\s*[dhms]\s*)+$/i.test(input.trim())) {
		return null;
	}

	const ms = parseDurationText(input);
	return (ms !== null && ms >= MIN_INTERVAL && ms <= MAX_INTERVAL) ? ms : null;
};

/**
 * Faellig, wenn aktiv, (bei Online_Only) live und das Intervall seit dem letzten Senden um ist. Noch nie gesendet
 * -> sofort, d. h. ein neuer Timer meldet sich im naechsten Cron-Tick. "live" null (unbekannt) zaehlt als offline,
 * damit ein Online-Timer bei API-Problemen lieber schweigt als in einen leeren Chat zu posten.
 */
export const isTimerDue = (timer: TimerState, live: boolean | null, now: number) => {
	if (!timer.Enabled || (timer.Online_Only && live !== true)) {
		return false;
	}

	return (timer.Last_Sent === null || now - timer.Last_Sent >= timer.Interval_Seconds * 1000);
};
