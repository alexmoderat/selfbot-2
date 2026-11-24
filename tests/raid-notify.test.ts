import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
	DEFAULT_RAID_MESSAGE, clampLead, cleanItemText, cleanResultText, formatRaidText, legacyItems, newItem, normalizeItem, raidPingMessages, testSchedule
} from "../utils/raid-notify.ts";

describe("raid-notify", () => {
	it("hoechstens 10 Mentions pro Nachricht, Vorlagen ({users}, {seconds})", () => {
		const users = Array.from({ length: 12 }, (_, i) => `u${i}`);
		const messages = raidPingMessages(users, DEFAULT_RAID_MESSAGE, 120);
		assert.equal(messages.length, 2);
		assert.match(messages[0], /^@u0 .* @u9 ⚡ Raid is happening! Type \+join to join! 120 seconds! ⚡$/);
		assert.equal(messages[1], "@u10 @u11 ⚡ Raid is happening! Type +join to join! 120 seconds! ⚡");
		assert.equal(formatRaidText("{USERS} in {Seconds}s", ["a", "b"], 15), "@a @b in 15s");
	});

	it("Zeitpunkt: -30 bis 120 Sekunden, Unsinn = 20", () => {
		assert.equal(clampLead(500), 120);
		assert.equal(clampLead(-99), -30);
		assert.equal(clampLead("abc"), 20);
		assert.equal(clampLead(0), 0);
		assert.equal(clampLead(undefined), 20);
	});

	it("Eintraege werden normalisiert", () => {
		assert.deepEqual(normalizeItem({ id: 3, on: true, seconds: 53, text: "  ", times: 9 }), { id: 3, on: true, seconds: 53, text: null, times: 5 });
		assert.deepEqual(newItem(1, 120), { id: 1, on: true, seconds: 120, text: null, times: 1 });
		assert.equal(cleanItemText("a\nb  "), "a b");
		assert.equal(cleanItemText(""), null);
		assert.equal(cleanItemText(5), null);
	});

	it("Test-Ablauf wie ein echter Raid: groesste Zeit zuerst, Wartezeit = Dauer minus Sekunden", () => {
		const items = [newItem(1, 20), newItem(2, 120), { ...newItem(3, 53), on: false }, newItem(4, -4)];
		const schedule = testSchedule(items);
		assert.deepEqual(schedule.map(s => [s.item.id, s.delayMs]), [[2, 0], [1, 100_000], [4, 124_000]]);
	});

	it("Ergebnistext ohne unsichtbare Zeichen, alte Einstellung wird zur Liste", () => {
		assert.equal(cleanResultText("12 users beat the raid level\u{E0000}​ "), "12 users beat the raid level");
		assert.deepEqual(legacyItems(20, "ninou2").map(i => [i.seconds, i.times]), [[120, 2], [20, 2]]);
		assert.deepEqual(legacyItems(20, "andere").map(i => [i.seconds, i.times]), [[120, 1], [20, 1]]);
	});
});
