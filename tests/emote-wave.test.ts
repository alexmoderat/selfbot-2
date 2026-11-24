import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { isEmoteOnly, isEmoteWave, isGeneratedName, isShoutoutText, isYoungAccount, nativeEmoteRanges } from "../utils/emote-wave.ts";

const known = new Set(["Kappa", "OMEGALUL", "forsenE"]);

describe("emote-wave", () => {
	it("generierte Namen", () => {
		for (const name of ["legal_rodina", "doubtful_dolli", "supremenanci14", "carleneaesthetic"]) {
			assert.equal(isGeneratedName(name), true, name);
		}
		for (const name of ["Ninou2", "a_b", "xX_Pro_Xx", "ninou_2_tv", "kurz", ""]) {
			assert.equal(isGeneratedName(name), false, name);
		}
		assert.equal(isGeneratedName(null), false);
	});

	it("native Emote-Bereiche aus dem IRC-Tag", () => {
		assert.deepEqual(nativeEmoteRanges("25:0-4,6-10/1902:12-16"), [[0, 4], [6, 10], [12, 16]]);
		assert.deepEqual(nativeEmoteRanges(""), []);
		assert.deepEqual(nativeEmoteRanges(undefined), []);
	});

	it("nur Emotes: native und bekannte Namen, mindestens drei Woerter", () => {
		assert.equal(isEmoteOnly("Kappa Kappa Kappa", "", known), true);
		assert.equal(isEmoteOnly("Kappa Kappa", "", known), false, "nur zwei");
		assert.equal(isEmoteOnly("Kappa hallo Kappa", "", known), false, "ein Wort ist kein Emote");
		assert.equal(isEmoteOnly("Kappa Kappa Kappa", "25:0-4,6-10,12-16", new Set()), true, "nativ laut Tag");
		assert.equal(isEmoteOnly("Kappa OMEGALUL forsenE", "", known), true);
	});

	it("Shoutout-Text und Kontoalter", () => {
		assert.equal(isShoutoutText("Please give shoutout"), true);
		assert.equal(isShoutoutText("Big shout-out to the mods"), true);
		assert.equal(isShoutoutText("hallo"), false);
		assert.equal(isYoungAccount({ ageDays: 30 }), true);
		assert.equal(isYoungAccount({ ageDays: 61 }), false);
		assert.equal(isYoungAccount(null), false);
	});

	it("nur alle drei Merkmale zusammen", () => {
		const base = { text: "Kappa Kappa Kappa", knownNames: known, login: "doubtful_dolli", age: { ageDays: 30 } };
		assert.equal(isEmoteWave(base), true);
		assert.equal(isEmoteWave({ ...base, login: "xX_Pro_Xx" }), false);
		assert.equal(isEmoteWave({ ...base, age: { ageDays: 400 } }), false);
		assert.equal(isEmoteWave({ ...base, text: "hallo zusammen" }), false);
		assert.equal(isEmoteWave({ ...base, text: "Please give shoutout" }), true);
	});
});
