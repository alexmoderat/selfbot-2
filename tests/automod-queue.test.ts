import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { findMentionTokens } from "../chat-modules/automod-queue/index.ts";
import { ModerationModule } from "../singletons/moderation-module.ts";
import type { ModerationPhrase } from "../singletons/moderation-phrases.ts";

const phrase = (data: Partial<ModerationPhrase>) => ({
	ID: 1, Duration: 60, Escalate: false, Incremental: false, Multiplier: 2, ...data
}) as ModerationPhrase;

describe("automod-queue", () => {
	it("erkennt gemischt geschriebene @mention-Token (Tracking), nicht normale Namen", () => {
		assert.deepEqual(findMentionTokens("hi @aBcDef und @xyZ1ab"), ["@aBcDef", "@xyZ1ab"]);
		assert.deepEqual(findMentionTokens("hi @kattah und @NORMAL"), []);
		assert.deepEqual(findMentionTokens("kein token"), []);
	});
});

describe("sb.modules.moderation.penalty", () => {
	it("normale Phrase: immer strafen, Dauer der Phrase", () => {
		const module = new ModerationModule();
		assert.deepEqual(module.penalty(phrase({ ID: 101, Duration: 600 }), 1, "u"), { punish: true, duration: 600 });
		assert.deepEqual(module.penalty(phrase({ ID: 101, Duration: null }), 1, "u"), { punish: true, duration: null });
	});

	it("Escalate: 1. Treffer nur zaehlen, 2. Timeout, ab 3. Ban", () => {
		const module = new ModerationModule();
		const p = phrase({ ID: 102, Escalate: true, Duration: 30 });
		assert.deepEqual(module.penalty(p, 7, "esc"), { punish: false, duration: null });
		assert.deepEqual(module.penalty(p, 7, "esc"), { punish: true, duration: 30 });
		assert.deepEqual(module.penalty(p, 7, "esc"), { punish: true, duration: null });
	});

	it("Incremental: Dauer verdoppelt sich je Wiederholung, getrennt je User", () => {
		const module = new ModerationModule();
		const p = phrase({ ID: 103, Incremental: true, Duration: 10, Multiplier: 2 });
		assert.equal(module.penalty(p, 8, "inc").duration, 10);
		assert.equal(module.penalty(p, 8, "inc").duration, 20);
		assert.equal(module.penalty(p, 8, "inc").duration, 40);
		assert.equal(module.penalty(p, 8, "other").duration, 10);
	});
});

describe("sb.modules.moderation.claim", () => {
	it("eine Nachricht wird nur einmal bestraft, ohne ID immer", () => {
		const module = new ModerationModule();
		assert.equal(module.claim("m1", 1000), true);
		assert.equal(module.claim("m1", 2000), false);
		assert.equal(module.claim("m2", 2000), true);
		assert.equal(module.claim(undefined), true);
		assert.equal(module.claim(null), true);
	});

	it("alte Eintraege verfallen nach einer Minute", () => {
		const module = new ModerationModule();
		assert.equal(module.claim("m1", 1000), true);
		assert.equal(module.claim("m1", 1000 + 61_000), true);
	});
});
