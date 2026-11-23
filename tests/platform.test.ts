import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Platform } from "../platforms/template.ts";

describe("Platform.trimMessage", () => {
	it("fasst Leerraum zusammen und kuerzt mit Auslassungszeichen", () => {
		assert.equal(Platform.trimMessage("  a \n b  ", 500), "a b");
		assert.equal(Platform.trimMessage("abcdef", 4), "abc…");
		assert.equal(Platform.trimMessage("abcd", 4), "abcd");
	});
});
