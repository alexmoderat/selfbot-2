import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { FOLLOW_BOT_NAME_PATTERN, hasDefaultAvatar } from "../chat-modules/follow-protection/index.ts";
import { trackRaidMessage, type RaidEntry } from "../chat-modules/raid-protection/index.ts";

describe("follow-protection", () => {
	it("Namensmuster: nur Kleinbuchstaben, 9-16 Buchstaben, bis zu 4 Ziffern", () => {
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("abalaktedeja"), true);
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("abalaktedeja1234"), true);
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("abalaktedeja12345"), false);
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("kurzname"), false);
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("Abalaktedeja"), false);
		assert.equal(FOLLOW_BOT_NAME_PATTERN.test("abala_ktedeja"), false);
	});

	it("Standard-Profilbild an der URL erkennen", () => {
		assert.equal(hasDefaultAvatar("https://static-cdn.jtvnw.net/user-default-pictures-uv/abc-profile_image-300x300.png"), true);
		assert.equal(hasDefaultAvatar("https://static-cdn.jtvnw.net/jtv_user_pictures/xyz-profile_image-300x300.png"), false);
		assert.equal(hasDefaultAvatar(undefined), false);
		assert.equal(hasDefaultAvatar(null), false);
	});
});

describe("raid-protection", () => {
	const entry = (id: number, ts: number): RaidEntry => ({ userId: String(id), userName: `u${id}`, ts });

	it("loest bei 8 verschiedenen Erstnachrichten binnen 5 s aus und leert den Speicher", () => {
		const store = new Map<number, RaidEntry[]>();
		for (let i = 1; i <= 7; i++) {
			assert.equal(trackRaidMessage(store, 1, entry(i, i * 100)), null);
		}
		const hit = trackRaidMessage(store, 1, entry(8, 900));
		assert.equal(hit?.length, 8);
		assert.deepEqual(store.get(1), []);
	});

	it("derselbe User zaehlt einmal, alte Eintraege verfallen, Channels sind getrennt", () => {
		const store = new Map<number, RaidEntry[]>();
		for (let i = 1; i <= 7; i++) {
			trackRaidMessage(store, 1, entry(i, 0));
		}
		assert.equal(trackRaidMessage(store, 1, entry(7, 100)), null, "User 7 schon drin");
		assert.equal(trackRaidMessage(store, 2, entry(8, 100)), null, "anderer Channel");
		assert.equal(trackRaidMessage(store, 1, entry(9, 6000)), null, "die ersten sind nach 5 s abgelaufen");
	});
});
