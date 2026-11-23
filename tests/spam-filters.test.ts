import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { isAsciiArtSpam } from "../chat-modules/ascii-art-filter/index.ts";
import { normalize, trackFirstMessage, type Entry } from "../chat-modules/duplicate-spam/index.ts";
import { countNonLatin } from "../chat-modules/language-moderation/index.ts";
import { isSuppressed, suppressChannel } from "../singletons/raid-suppression.ts";

const entry = (userId: string, ts: number): Entry => ({ userName: `user${userId}`, userId, ts });

describe("duplicate-spam", () => {
	it("Zahlen werden zu #, Leerraum und Gross-/Kleinschreibung egal", () => {
		assert.equal(normalize("  Join   Now 12345 "), "join now #");
		assert.equal(normalize("join now 999"), normalize("JOIN NOW 1"));
	});

	it("loest ab 4 verschiedenen Usern im Zeitfenster aus", () => {
		const map = new Map<string, Entry[]>();
		assert.equal(trackFirstMessage(map, "x", entry("1", 0), 0), null);
		assert.equal(trackFirstMessage(map, "x", entry("2", 1000), 1000), null);
		assert.equal(trackFirstMessage(map, "x", entry("3", 2000), 2000), null);
		const hit = trackFirstMessage(map, "x", entry("4", 3000), 3000);
		assert.deepEqual(hit?.map(i => i.userId), ["1", "2", "3", "4"]);
		assert.equal(map.has("x"), false, "Eintrag nach dem Ausloesen entfernt");
	});

	it("derselbe User zaehlt nur einmal, alte Eintraege verfallen nach 10 s", () => {
		const map = new Map<string, Entry[]>();
		trackFirstMessage(map, "x", entry("1", 0), 0);
		trackFirstMessage(map, "x", entry("1", 1000), 1000);
		trackFirstMessage(map, "x", entry("2", 2000), 2000);
		assert.equal(trackFirstMessage(map, "x", entry("3", 3000), 3000), null, "nur 3 verschiedene");
		assert.equal(trackFirstMessage(map, "x", entry("4", 20_000), 20_000), null, "die frueheren sind abgelaufen");
	});
});

describe("ascii-art-filter", () => {
	it("Braille- und Blockzeichen als Bild", () => {
		assert.equal(isAsciiArtSpam("⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿"), true);
		assert.equal(isAsciiArtSpam("█▓▒░█▓▒░█▓▒░█▓▒░"), true);
	});

	it("normaler Text, Emoji und wenige Zeichen nicht", () => {
		assert.equal(isAsciiArtSpam("hello world 😀 Kappa"), false);
		assert.equal(isAsciiArtSpam("⣿⣿ hallo"), false);
		assert.equal(isAsciiArtSpam("a lot of normal words here and one ⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿ block that is short vs total text length okay"), false);
	});
});

describe("language-moderation", () => {
	it("zaehlt nicht-lateinische Zeichen", () => {
		assert.equal(countNonLatin("hello"), 0);
		assert.equal(countNonLatin("ты соси"), 6);
		assert.equal(countNonLatin("こんにちは"), 5);
	});
});

describe("raid-suppression", () => {
	it("Raid setzt den Channel kurz aus", () => {
		
		assert.equal(isSuppressed(999_001), false);
		suppressChannel(999_001, 5000);
		assert.equal(isSuppressed(999_001), true);
	});
});
