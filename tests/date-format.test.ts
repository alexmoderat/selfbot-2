import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fmtDate, fmtDateTimeUtc, ordinal } from "../utils/date-format.ts";

describe("Datumsformate wie sb-v2", () => {
	it("Ordnungszahlen inklusive 11-13", () => {
		assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal),
			["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
	});

	it("Datum und Zeit in UTC", () => {
		assert.equal(fmtDate("2026-10-23"), "october 23rd 2026");
		assert.equal(fmtDateTimeUtc("2026-10-23T23:30:00+02:00"), "october 23rd 2026 21:30 UTC");
	});
});
