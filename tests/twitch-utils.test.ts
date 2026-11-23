import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isChatMessageEvent, resolveRefreshToken, stripReplyMention } from "../platforms/twitch-utils.ts";

describe("resolveRefreshToken", () => {
	it("nutzt den rotierten Token nur, solange .env unveraendert ist", () => {
		assert.equal(resolveRefreshToken("env1", null), "env1");
		assert.equal(resolveRefreshToken("env1", { source: "env1", current: "rot1" }), "rot1");
		// neue OAuth-Runde mit neuen Scopes: .env gewinnt (Supibot-Falle)
		assert.equal(resolveRefreshToken("env2", { source: "env1", current: "rot1" }), "env2");
	});
});

describe("Chat-Events", () => {
	it("erkennt gueltige Chat-Events", () => {
		const event = {
			broadcaster_user_id: "1", broadcaster_user_login: "a", chatter_user_id: "2",
			chatter_user_login: "b", chatter_user_name: "B", message_id: "m",
			message: { text: "hi" }, message_type: "text", badges: [], color: "", reply: null
		};
		assert.equal(isChatMessageEvent(event), true);
		assert.equal(isChatMessageEvent({ ...event, message: null }), false);
		assert.equal(isChatMessageEvent(null), false);
	});

	it("entfernt die Antwort-Erwaehnung nur bei Antworten", () => {
		assert.equal(stripReplyMention("@someone ?ping", true), "?ping");
		assert.equal(stripReplyMention("@someone ?ping", false), "@someone ?ping");
	});
});
