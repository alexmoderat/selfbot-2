import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseParametersFromArguments } from "../utils/parameters.ts";

const defs = [
	{ name: "channel", type: "string" },
	{ name: "count", type: "number" },
	{ name: "raw", type: "boolean" }
] as const;

describe("parseParametersFromArguments", () => {
	it("trennt Parameter von normalen Argumenten", () => {
		const result = parseParametersFromArguments(defs, ["hello", "channel:forsen", "count:5", "world"]);
		assert.deepEqual(result, { success: true, args: ["hello", "world"], parameters: { channel: "forsen", count: 5 } });
	});

	it("liest Werte in Anfuehrungszeichen ueber mehrere Woerter", () => {
		const result = parseParametersFromArguments(defs, ["channel:\"two", "words\"", "rest"]);
		assert.deepEqual(result, { success: true, args: ["rest"], parameters: { channel: "two words" } });
	});

	it("akzeptiert einwortige Werte in Anfuehrungszeichen", () => {
		const result = parseParametersFromArguments(defs, ["channel:\"one\""]);
		assert.deepEqual(result, { success: true, args: [], parameters: { channel: "one" } });
	});

	it("meldet offene Anfuehrungszeichen", () => {
		const result = parseParametersFromArguments(defs, ["channel:\"open", "end"]);
		assert.equal(result.success, false);
	});

	it("meldet falsche Typen", () => {
		assert.equal(parseParametersFromArguments(defs, ["count:abc"]).success, false);
		assert.equal(parseParametersFromArguments(defs, ["count:"]).success, false);
		assert.equal(parseParametersFromArguments(defs, ["raw:yes"]).success, false);
	});

	it("parst Booleans", () => {
		const result = parseParametersFromArguments(defs, ["raw:true"]);
		assert.deepEqual(result, { success: true, args: [], parameters: { raw: true } });
	});

	it("laesst unbekannte name:wert-Tokens und URLs als Argumente stehen", () => {
		const result = parseParametersFromArguments(defs, ["foo:bar", "https://example.com"]);
		assert.deepEqual(result, { success: true, args: ["foo:bar", "https://example.com"], parameters: {} });
	});

	it("liest nach -- keine Parameter mehr", () => {
		const result = parseParametersFromArguments(defs, ["count:1", "--", "count:2"]);
		assert.deepEqual(result, { success: true, args: ["count:2"], parameters: { count: 1 } });
	});
});

describe("Parameter-Typ regex", () => {
	it("liest /body/flags und nackten Text wie supi-core", async () => {
		const { parseRegex } = await import("../utils/parameters.ts");
		assert.equal(String(parseRegex(";", false)), "/;/");
		assert.equal(String(parseRegex("/a|b/i", false)), "/a|b/i");
		assert.equal(parseRegex("(", false), null);
	});

	it("erzwingt mit linearer Engine das l-Flag und ersetzt i durch Zeichengruppen", async () => {
		const { parseRegex } = await import("../utils/parameters.ts");
		assert.equal(String(parseRegex("/ab/i", true)), "/[aA][bB]/l");
	});

	it("liefert im Parser ein RegExp-Objekt", () => {
		const result = parseParametersFromArguments([{ name: "delimiter", type: "regex" }], ["delimiter:;", "a;b"]);
		assert.equal(result.success, true);
		if (result.success) {
			assert.ok(result.parameters.delimiter instanceof RegExp);
			assert.deepEqual(result.args, ["a;b"]);
		}
	});
});
