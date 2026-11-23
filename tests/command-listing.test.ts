import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatUsage, invocationPrefix, parseLegacyCommandSource, spacePrefix } from "../utils/command-listing.ts";

describe("Prefix-Formatierung", () => {
	it("Wortprefixe mit Leerzeichen, Zeichenprefixe ohne", () => {
		assert.equal(spacePrefix("sb"), "sb ");
		assert.equal(spacePrefix("?"), "?");
		assert.equal(invocationPrefix({ noPrefix: true }, "sb"), "!");
	});

	it("Usage mit Prefix, Usages mit ! bleiben unveraendert", () => {
		assert.equal(formatUsage({ noPrefix: false, Usage: "ping" }, "sb"), "sb ping");
		assert.equal(formatUsage({ noPrefix: true, Usage: "8ball <q>" }, "sb"), "!8ball <q>");
		assert.equal(formatUsage({ noPrefix: false, Usage: "!subraid" }, "sb"), "!subraid");
		assert.equal(formatUsage({ noPrefix: false, Usage: null }, "sb"), null);
	});
});

describe("parseLegacyCommandSource", () => {
	it("liest die Felder einer sb-v2-Command-Datei", () => {
		const source = `module.exports = declare({
  Name: 'vod',
  Aliases: ['vods'],
  Flags: ['no-prefix'],
  Cooldown: 3000,
  Permission: 'everyone',
  Description: 'Latest VOD of a streamer. It\\'s great.',
  Usage: 'vod [channel]',
  Code: async () => null,
});`;
		assert.deepEqual(parseLegacyCommandSource(source), {
			Name: "vod",
			Aliases: ["vods"],
			Description: "Latest VOD of a streamer. It's great.",
			Usage: "vod [channel]",
			permission: "everyone",
			noPrefix: true
		});
	});

	it("ohne declare() oder Name: null", () => {
		assert.equal(parseLegacyCommandSource("module.exports = require('x');"), null);
		assert.equal(parseLegacyCommandSource("declare({ Code: () => 1 })"), null);
	});
});
