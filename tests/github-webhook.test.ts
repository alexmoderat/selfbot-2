import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { isDuplicate, validSignature } from "../web/routes-github.ts";

describe("github-webhook", () => {
	it("Signatur nur mit dem richtigen Secret", () => {
		const body = Buffer.from("{\"a\":1}");
		const good = `sha256=${crypto.createHmac("sha256", "geheim").update(body).digest("hex")}`;
		assert.equal(validSignature("geheim", body, good), true);
		assert.equal(validSignature("anders", body, good), false);
		assert.equal(validSignature("geheim", body, "sha256=00"), false);
		assert.equal(validSignature(undefined, body, good), false);
		assert.equal(validSignature("geheim", undefined, good), false);
	});

	it("doppelte Lieferungen nur einmal", () => {
		assert.equal(isDuplicate("d-1"), false);
		assert.equal(isDuplicate("d-1"), true);
		assert.equal(isDuplicate(undefined), false);
	});
});
