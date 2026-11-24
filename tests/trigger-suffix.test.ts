import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { triggerOf, withTrigger } from "../utils/trigger-suffix.ts";

describe("trigger-suffix", () => {
	it("nur fuer ninou2, nicht fuer !csi", () => {
		assert.equal(triggerOf({ invocation: "ll", usedPrefix: "!", userId: 4293, commandName: "lastlive" }), "[!ll]");
		assert.equal(triggerOf({ invocation: "ll", usedPrefix: "!", userId: 1 }), null);
		assert.equal(triggerOf({ invocation: "csi", usedPrefix: "!", userId: 4293, commandName: "streaminfoschange" }), null);
		assert.equal(triggerOf({ invocation: "ping", usedPrefix: "sb ", userId: 4293 }), "[sb ping]");
	});

	it("Text wird gekuerzt, damit der Befehl ins Limit passt", () => {
		const info = { invocation: "ll", usedPrefix: "!", userId: 4293 };
		assert.equal(withTrigger("hello", info, 500), "hello [!ll]");
		const long = withTrigger("x".repeat(600), info, 100);
		assert.equal(long.length, 100);
		assert.ok(long.endsWith(" [!ll]"));
		assert.equal(withTrigger("hello", { ...info, userId: 2 }, 500), "hello");
	});
});
