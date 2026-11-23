import { test } from "node:test";
import assert from "node:assert/strict";
import { isTimerDue, parseTimerInterval } from "../utils/timers.ts";

const HOUR = 3_600_000;
const timer = (p: Partial<Parameters<typeof isTimerDue>[0]> = {}) => ({ Interval_Seconds: 4 * 3600, Online_Only: true, Enabled: true, Last_Sent: null, ...p });

test("timers: Intervall 5 min bis 7 Tage, nur reine Dauerangaben", () => {
	assert.equal(parseTimerInterval("4h"), 4 * HOUR);
	assert.equal(parseTimerInterval("1h30m"), 1.5 * HOUR);
	assert.equal(parseTimerInterval("5m"), 5 * 60_000);
	assert.equal(parseTimerInterval("7d"), 7 * 24 * HOUR);
	assert.equal(parseTimerInterval("4m"), null);
	assert.equal(parseTimerInterval("8d"), null);
	assert.equal(parseTimerInterval("hello"), null);
	assert.equal(parseTimerInterval("4hours"), null);
});

test("timers: faellig nur live, aktiv und nach Ablauf des Intervalls", () => {
	const now = 100 * HOUR;
	assert.equal(isTimerDue(timer(), true, now), true, "noch nie gesendet -> sofort");
	assert.equal(isTimerDue(timer(), false, now), false, "offline");
	assert.equal(isTimerDue(timer(), null, now), false, "Live-Status unbekannt zaehlt als offline");
	assert.equal(isTimerDue(timer({ Online_Only: false }), false, now), true, "offline:true sendet auch offline");
	assert.equal(isTimerDue(timer({ Enabled: false }), true, now), false);
	assert.equal(isTimerDue(timer({ Last_Sent: now - 3 * HOUR }), true, now), false);
	assert.equal(isTimerDue(timer({ Last_Sent: now - 4 * HOUR }), true, now), true);
});
