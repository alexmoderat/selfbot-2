/**
 * Reine Timer-Logik (alexmoderat, 31.10.2026: "ja wir sollten mal timer adden", Anlass ninou2: Promo-Text "each 4/6 hours").
 * Ohne DB/Netz, damit testbar - Speicherung in singletons/timers.ts, Versand in crons/timers. Die Schreibweise von addtimer
 * folgt dem Bot von fookstee: interval:1s message:text, i:1s text, 1sec text, 1s text; Namen sind die ersten 8 Zeichen der UUID.
 */
export const MAX_INTERVAL = 7 * 86_400_000;
export const DEFAULT_MIN_INTERVAL_SECONDS = 300;
export const MAX_TIMERS_PER_CHANNEL = 10;
export const MAX_MESSAGE_LENGTH = 450;

export type TimerState = {
	Interval_Seconds: number;
	Online_Only: boolean;
	Offline_Only: boolean;
	Live_Channel: number | null;
	Sync_Group: string | null;
	Enabled: boolean;
	Last_Sent: number | null;
};

const UNIT_MS: Record<string, number> = {
	d: 86_400_000, day: 86_400_000, days: 86_400_000,
	h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000,
	m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
	s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000
};
const INTERVAL_TEXT = /^(\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*)+$/i;

/** "4h", "1h30m", "90m", "1sec", "1 hour 10 s" -> ms; null bei Unsinn oder ausserhalb von minSeconds bis 7 Tage */
export const parseTimerInterval = (input: string, minSeconds = DEFAULT_MIN_INTERVAL_SECONDS): number | null => {
	const text = input.trim();
	if (!INTERVAL_TEXT.test(text)) {
		return null;
	}

	let total = 0;
	for (const match of text.matchAll(/(\d+)\s*([a-z]+)/gi)) {
		total += Number(match[1]) * UNIT_MS[match[2].toLowerCase()];
	}

	return (total >= minSeconds * 1000 && total <= MAX_INTERVAL) ? total : null;
};

/** Ist das Wort ueberhaupt als Intervall gemeint (egal ob erlaubt)? Dann ist es kein Teil des Textes */
export const looksLikeInterval = (word: string) => INTERVAL_TEXT.test(word.trim());

/**
 * Argumente von addtimer: Intervall aus interval:/i: oder dem ersten Wort, Text aus message: oder dem Rest.
 * Mit interval:/i: gehoeren alle Woerter zum Text; ohne message: bleibt der Rest als Text.
 */
export const parseAddArguments = (words: readonly string[], params: { interval?: string; i?: string; message?: string; }) => {
	let interval = params.interval ?? params.i;
	let rest = [...words];
	if (interval === undefined && rest.length > 0 && looksLikeInterval(rest[0])) {
		interval = rest.shift();
	}

	const message = (params.message ?? rest.join(" ")).trim();
	return { interval, message };
};

/** Intervall genau anzeigen, mit Sekunden ("1h 10s" statt gerundet "1h" - alexmoderat, 19.11.2026) */
export const formatInterval = (seconds: number) => {
	let rest = Math.round(seconds);
	const parts: string[] = [];
	for (const [unit, size] of [["d", 86_400], ["h", 3600], ["m", 60], ["s", 1]] as const) {
		const n = Math.floor(rest / size);
		rest -= n * size;
		if (n > 0) {
			parts.push(`${n}${unit}`);
		}
	}

	return parts.join(" ") || "0s";
};

/** Anzeige der Live-Bedingung */
export const timerMode = (timer: Pick<TimerState, "Online_Only" | "Offline_Only">) => (timer.Offline_Only) ? "offline only" : (timer.Online_Only) ? "live only" : "always";

/** Name eines Timers: die ersten 8 Zeichen der UUID */
export const timerName = (uuid: string) => uuid.slice(0, 8);

/**
 * Faellig, wenn aktiv, (bei Online_Only) live bzw. (bei Offline_Only) offline, (bei Live_Channel) der andere Channel live und das
 * Intervall seit dem letzten Senden um ist. Noch nie gesendet -> sofort. "live" null (unbekannt) zaehlt als nicht bestaetigt:
 * ein Online-Timer schweigt dann lieber, ein Offline-Timer ebenso (lieber nicht in einen laufenden Stream posten).
 */
export const isTimerDue = (timer: TimerState, live: boolean | null, now: number, otherLive: boolean | null = null) => {
	if (!timer.Enabled || (timer.Online_Only && live !== true) || (timer.Offline_Only && live !== false)) {
		return false;
	}
	else if (timer.Live_Channel && otherLive !== true) {
		return false;
	}

	return timer.Last_Sent === null || now - timer.Last_Sent >= timer.Interval_Seconds * 1000;
};

/**
 * Timer einer Sync-Gruppe zaehlen das Intervall ab dem letzten Senden irgendeines Timers der Gruppe (ninou2, 19.11.2026:
 * "+ed in beiden Chats, gemeinsamer Dungeon-Cooldown"). Liefert den Timer mit dem spaetesten Last_Sent der Gruppe.
 */
export const withGroupLastSent = <T extends TimerState>(timer: T, all: readonly T[]): T => {
	if (!timer.Sync_Group) {
		return timer;
	}

	const latest = all
		.filter(i => i.Sync_Group === timer.Sync_Group)
		.reduce<number | null>((max, i) => (i.Last_Sent !== null && (max === null || i.Last_Sent > max)) ? i.Last_Sent : max, timer.Last_Sent);
	return { ...timer, Last_Sent: latest };
};
