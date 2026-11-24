import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { chunkMessages, splitMessages } from "../singletons/custom-commands.ts";
import { repostText, isDuplicate, CHANNELS } from "../chat-modules/watch-streak-repost/index.ts";
import { formatSavedStreamInfos, formatStreamInfosChange } from "../commands/streaminfoschange/index.ts";

describe("Custom-Command-Aufteilung", () => {
	it("kurzer Text bleibt, langer wird an ' // ' oder Leerzeichen geteilt", () => {
		assert.deepEqual(splitMessages("kurz"), ["kurz"]);
		const items = Array.from({ length: 40 }, (_, i) => `@channel${i}`);
		const parts = splitMessages(items.join(" // "));
		assert.ok(parts.length > 1);
		assert.ok(parts.every(i => i.length <= 480));
		assert.equal(parts.join(" // "), items.join(" // "));
		assert.deepEqual(chunkMessages("head: ", ["a", "b", "c"], ", ", 10), ["head: a, b", "c"]);
	});
});

describe("Watch-Streak-Repost", () => {
	it("zwei Channels, doppelte Meldung nur einmal", () => {
		assert.ok(CHANNELS.has("im_row1") && CHANNELS.has("ninou2"));
		assert.equal(repostText("x", 7), "x watched 7 consecutive streams and sparked a watch streak! W @x wW streak");
		assert.equal(isDuplicate("id-1", 1_000), false);
		assert.equal(isDuplicate("id-1", 2_000), true);
		assert.equal(isDuplicate("id-1", 1_000 + 11 * 60_000), false);
	});
});

describe("csi2", () => {
	it("mit Ausrufezeichen statt Schraegstrich", () => {
		assert.equal(formatStreamInfosChange("G", "T", true), "the current stream infos are : !setgame G !settitle T");
		assert.equal(formatSavedStreamInfos("G", "T"), "stream infos are : /setgame G /settitle T");
	});
});
