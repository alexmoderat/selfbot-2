import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { toDecimal } from "../singletons/fake-live.ts";
import { FAKE_LIVE_MAX_DISTANCE, hammingDistance } from "../utils/image-hash.ts";

describe("Fake-Live: Hash", () => {
	it("Hex -> Dezimal fuer BIT_COUNT in SQL (volle 64 Bit)", () => {
		assert.equal(toDecimal("0"), "0");
		assert.equal(toDecimal("ff"), "255");
		assert.equal(toDecimal("ffffffffffffffff"), "18446744073709551615");
		assert.equal(toDecimal("8000000000000000"), "9223372036854775808");
	});

	it("ungueltige Hashes werden abgelehnt (kein SQL aus Benutzerdaten)", () => {
		assert.throws(() => toDecimal("xyz"));
		assert.throws(() => toDecimal("1; DROP TABLE x"));
		assert.throws(() => toDecimal(""));
		assert.throws(() => toDecimal("fffffffffffffffff"), "mehr als 16 Stellen");
	});

	it("Hamming-Distanz und Schwelle", () => {
		assert.equal(hammingDistance("ffffffffffffffff", "ffffffffffffffff"), 0);
		assert.equal(hammingDistance("0000000000000000", "000000000000003f"), 6);
		assert.ok(hammingDistance("0000000000000000", "000000000000003f") <= FAKE_LIVE_MAX_DISTANCE);
		assert.ok(hammingDistance("0000000000000000", "000000000000007f") > FAKE_LIVE_MAX_DISTANCE);
	});
});
