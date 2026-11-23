import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SupiDate } from "supi-core";

import { formatReport, splitKind, summarize } from "../utils/sightings.ts";

describe("Sightings", () => {
	it("Zusammenfassung und Report", () => {
		const rows = [
			{ Channel_Name: "a", Seen_At: new SupiDate("2026-10-01T10:00:00Z"), Normalized_Text: "fm::hi" },
			{ Channel_Name: "b", Seen_At: new SupiDate("2026-10-02T10:00:00Z"), Normalized_Text: "fm::hi" },
			{ Channel_Name: "b", Seen_At: new SupiDate("2026-10-03T10:00:00Z"), Normalized_Text: "vb::x.com" }
		];
		const summary = summarize(rows);
		assert.equal(summary?.count, 3);
		assert.equal(summary?.channels, 2);
		assert.equal(summary?.lastChannel, "b");
		assert.deepEqual(summary?.topTexts[0], { text: "hi", count: 2 });
		assert.deepEqual(splitKind("vb::x.com"), { kind: "vb", text: "x.com" });
		assert.match(formatReport("u", "1", rows, false), /3 sightings in 2 channels/);
		assert.equal(summarize([]), null);
	});
});
