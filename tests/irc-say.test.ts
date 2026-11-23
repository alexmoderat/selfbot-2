import { it } from "node:test";
import assert from "node:assert/strict";
import { buildPrivmsg } from "../singletons/irc-reader.ts";
import { platformConfigSchema } from "../config.ts";

it("irc say: PRIVMSG mit Reply-Tag, Zeilenumbrueche raus, gleiche Nachricht bekommt unsichtbares Zeichen", () => {
	assert.equal(buildPrivmsg("SgxBriel", "hi\nthere", null, null).line, "PRIVMSG #sgxbriel :hi there");
	assert.equal(buildPrivmsg("sgxbriel", "hi", "abc-1", null).line, "@reply-parent-msg-id=abc-1 PRIVMSG #sgxbriel :hi");
	assert.equal(buildPrivmsg("sgxbriel", "hi", null, "hi").line, "PRIVMSG #sgxbriel :hi \u{E0000}");
});

it("twitch config: transport irc braucht keinen Webhook, eventsub schon (Gabriels Bot, 30.10.2026)", () => {
	const base = { ID: 1, type: "twitch", active: true, selfName: "x", selfId: "1", messageLimit: 500 };
	const irc = platformConfigSchema.parse({ ...base, platform: { transport: "irc", dedupeWindow: 1000 } });
	assert.equal((irc.platform as { transport: string; }).transport, "irc");
	assert.throws(() => platformConfigSchema.parse({ ...base, platform: { dedupeWindow: 1000 } }));
	const es = platformConfigSchema.parse({ ...base, platform: { webhook: { port: 1, publicUrl: "https://x.y/z" }, dedupeWindow: 1000 } });
	assert.equal((es.platform as { transport: string; }).transport, "eventsub");
});
