import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { sightingKey } from "../singletons/network-bot-detector.ts";
import { DISCORD_SCAM_PATTERN, SOCIAL_SCAM_PATTERN, collapseUnambiguousTlds, getRule } from "../utils/network-bot-rules.ts";
import { USERNAME_EVADER_PATTERNS, findEvaderPattern } from "../utils/username-evader.ts";
import { RETENTION_HOURS } from "../crons/sighting-cleanup/index.ts";

describe("Netzwerk-Bots", () => {
	it("Discord-/Social-Media-Muster inkl. bekannter Umgehungen", () => {
		assert.equal(DISCORD_SCAM_PATTERN.test("@dd me up on D1sc0rd"), true);
		assert.equal(DISCORD_SCAM_PATTERN.test("Bet you on Discord? Mine's rothxz if you wanna add me."), true);
		assert.equal(DISCORD_SCAM_PATTERN.test("i love discord"), false);
		assert.equal(SOCIAL_SCAM_PATTERN.test("Add me on Snapchat Eny1233"), true);
		assert.equal(SOCIAL_SCAM_PATTERN.test("snapchat is fun"), false);
	});

	it("vb: Leerzeichen statt Punkt nur bei eindeutigen TLDs", () => {
		assert.equal(collapseUnambiguousTlds("streamerbeat com"), "streamerbeat.com");
		assert.equal(collapseUnambiguousTlds("twitchmax .com"), "twitchmax.com");
		assert.equal(collapseUnambiguousTlds("das es gibt"), "das es gibt");
	});

	it("Schluessel je Kategorie: fm Text, vb Domain, Allowlist faellt raus", () => {
		assert.equal(sightingKey(getRule("fm"), "Hello There", null), "fm::hello there");
		assert.equal(sightingKey(getRule("vb"), "20 viewers free at streamerbeat com", null), "vb::streamerbeat.com");
		assert.equal(sightingKey(getRule("vb"), "check out twitch.tv/xyz", null), null);
		assert.equal(sightingKey(getRule("dc"), "hello", null), null);
		// gesplittet ueber zwei Nachrichten (mary0as, 31.08.2026)
		assert.equal(sightingKey(getRule("dc"), "discord @xyz", "Add me up on discord @xyz"), "dc::discord @xyz");
	});

	it("Schwellen: first-message strenger als die Musterkategorien", () => {
		assert.deepEqual([getRule("fm").minChannelsDefault, getRule("fm").minChannelsNewAccount], [10, 8]);
		for (const category of ["vb", "dc", "sm"] as const) {
			assert.deepEqual([getRule(category).minChannelsDefault, getRule(category).minChannelsNewAccount], [3, 2]);
		}
	});

	it("username-evader-ban: Muster nur im eigenen Channel", () => {
		assert.equal(findEvaderPattern("mtxei", "buhmystic")?.source, "mystic");
		assert.equal(findEvaderPattern("mtxei", "harmless"), null);
		assert.equal(findEvaderPattern("ninou2", "buhmystic"), null);
		assert.ok(USERNAME_EVADER_PATTERNS.mtxei);
	});

	it("Aufbewahrung der Sichtungen deckt das 10-Minuten-Fenster ab", () => {
		assert.ok(RETENTION_HOURS * 60 >= 10);
	});
});
