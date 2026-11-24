import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { formatMemory, formatUptime, registerBotStatusVariables } from "../utils/bot-status.ts";
import { resolveVariables } from "../utils/variables.ts";

describe("bot-status", () => {
	it("Format", () => {
		assert.equal(formatUptime(5), "5s");
		assert.equal(formatUptime(125), "2m 5s");
		assert.equal(formatUptime((15 * 3600) + (21 * 60) + 39), "15h 21m 39s");
		assert.equal(formatUptime((2 * 86400) + 60), "2d 0h 1m 0s");
		assert.equal(formatMemory(301.29 * 1024 ** 2), "301.29MiB");
	});

	it("Variablen im Text", async () => {
		registerBotStatusVariables({ irc: () => ({ joined: 250, connections: 10 }), pubsub: () => ({ connections: 3 }), live: () => 10 });
		const text = await resolveVariables("joined: {bot_joined} ({bot_live} live) | irc: {bot_irc} | ps: {bot_ps}");
		assert.equal(text, "joined: 250 (10 live) | irc: 10 | ps: 3");
	});
});
