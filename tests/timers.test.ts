import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { formatInterval, isTimerDue, looksLikeInterval, parseAddArguments, parseTimerInterval, timerMode, timerName, withGroupLastSent, type TimerState } from "../utils/timers.ts";

const HOUR = 3_600_000;
const timer = (p: Partial<TimerState> = {}): TimerState => ({
	Interval_Seconds: 4 * 3600, Online_Only: true, Offline_Only: false, Live_Channel: null, Sync_Group: null, Enabled: true, Last_Sent: null, ...p
});

describe("timers: Intervall", () => {
	it("Grenzen, Schreibweisen und Unsinn", () => {
		assert.equal(parseTimerInterval("4h"), 4 * HOUR);
		assert.equal(parseTimerInterval("1h30m"), 1.5 * HOUR);
		assert.equal(parseTimerInterval("5m"), 5 * 60_000);
		assert.equal(parseTimerInterval("7d"), 7 * 24 * HOUR);
		assert.equal(parseTimerInterval("4m"), null, "unter dem Minimum von 5 min");
		assert.equal(parseTimerInterval("8d"), null);
		assert.equal(parseTimerInterval("hello"), null);
		assert.equal(parseTimerInterval("4 hours"), 4 * HOUR);
		assert.equal(parseTimerInterval("90 mins"), 1.5 * HOUR);
	});

	it("kleineres Minimum (fookstee-Beispiele 1s und 1sec)", () => {
		assert.equal(parseTimerInterval("1s", 1), 1000);
		assert.equal(parseTimerInterval("1sec", 1), 1000);
		assert.equal(parseTimerInterval("1s"), null, "Standard-Minimum 5 min");
		assert.equal(parseTimerInterval("30 seconds", 5), 30_000);
		assert.equal(parseTimerInterval("3s", 5), null);
	});

	it("erkennt, ob ein Wort ein Intervall ist", () => {
		assert.equal(looksLikeInterval("1s"), true);
		assert.equal(looksLikeInterval("1sec"), true);
		assert.equal(looksLikeInterval("4h"), true);
		assert.equal(looksLikeInterval("trendy_mendy"), false);
		assert.equal(looksLikeInterval("10er_auf_kombi"), false);
	});

	it("Anzeige mit Sekunden", () => {
		assert.equal(formatInterval(3610), "1h 10s");
		assert.equal(formatInterval(14_400), "4h");
		assert.equal(formatInterval(90), "1m 30s");
		assert.equal(formatInterval(0), "0s");
	});
});

describe("timers: addtimer-Argumente wie bei fookstee", () => {
	it("alle fuenf Schreibweisen aus dem Screenshot", () => {
		const expected = { interval: "1s", message: "trendy_mendy" };
		assert.deepEqual(parseAddArguments([], { interval: "1s", message: "trendy_mendy" }), expected);
		assert.deepEqual(parseAddArguments(["trendy_mendy"], { interval: "1s" }), expected);
		assert.deepEqual(parseAddArguments(["trendy_mendy"], { i: "1s" }), expected);
		assert.deepEqual(parseAddArguments(["1sec", "trendy_mendy"], {}), { interval: "1sec", message: "trendy_mendy" });
		assert.deepEqual(parseAddArguments(["1s", "trendy_mendy"], {}), expected);
	});

	it("Text mit mehreren Woertern, Intervall nur vorn, nichts angegeben", () => {
		assert.deepEqual(parseAddArguments(["4h", "hello", "world", "1s"], {}), { interval: "4h", message: "hello world 1s" });
		assert.deepEqual(parseAddArguments(["hello", "4h"], {}), { interval: undefined, message: "hello 4h" });
		assert.deepEqual(parseAddArguments([], {}), { interval: undefined, message: "" });
	});

	it("Name ist der Anfang der UUID", () => {
		assert.equal(timerName("1a026a85-1a42-4479-8f49-2a6d945c9460"), "1a026a85");
	});
});

describe("timers: faellig", () => {
	const now = 100 * HOUR;

	it("nur live, aktiv und nach Ablauf des Intervalls", () => {
		assert.equal(isTimerDue(timer(), true, now), true, "noch nie gesendet -> sofort");
		assert.equal(isTimerDue(timer(), false, now), false);
		assert.equal(isTimerDue(timer(), null, now), false, "unbekannt zaehlt nicht als live");
		assert.equal(isTimerDue(timer({ Online_Only: false }), false, now), true);
		assert.equal(isTimerDue(timer({ Enabled: false }), true, now), false);
		assert.equal(isTimerDue(timer({ Last_Sent: now - 3 * HOUR }), true, now), false);
		assert.equal(isTimerDue(timer({ Last_Sent: now - 4 * HOUR }), true, now), true);
	});

	it("offline only, whenlive-Channel", () => {
		const offline = timer({ Online_Only: false, Offline_Only: true });
		assert.equal(isTimerDue(offline, false, now), true);
		assert.equal(isTimerDue(offline, true, now), false);
		assert.equal(isTimerDue(offline, null, now), false, "unbekannt: lieber nicht in einen laufenden Stream");
		const other = timer({ Online_Only: false, Live_Channel: 7 });
		assert.equal(isTimerDue(other, false, now, true), true);
		assert.equal(isTimerDue(other, false, now, false), false);
		assert.equal(isTimerDue(other, false, now, null), false);
	});

	it("Sync-Gruppe: spaetestes Senden der Gruppe zaehlt", () => {
		const a = timer({ Sync_Group: "ed", Last_Sent: now - 5 * HOUR });
		const b = timer({ Sync_Group: "ed", Last_Sent: now - HOUR });
		const c = timer({ Sync_Group: "andere", Last_Sent: now - 9 * HOUR });
		assert.equal(withGroupLastSent(a, [a, b, c]).Last_Sent, now - HOUR);
		assert.equal(isTimerDue(withGroupLastSent(a, [a, b, c]), true, now), false);
		assert.equal(withGroupLastSent(c, [a, b, c]).Last_Sent, now - 9 * HOUR);
		assert.equal(withGroupLastSent(timer({ Last_Sent: 5 }), [a]).Last_Sent, 5);
	});

	it("Modus-Anzeige", () => {
		assert.equal(timerMode(timer()), "live only");
		assert.equal(timerMode(timer({ Online_Only: false })), "always");
		assert.equal(timerMode(timer({ Online_Only: false, Offline_Only: true })), "offline only");
	});
});
