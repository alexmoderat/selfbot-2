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

describe("Fester User-Token", () => {
	it("TWITCH_USER_TOKEN gewinnt, Client-ID kommt aus TWITCH_USER_CLIENT_ID", async () => {
		const { getUserToken, getUserClientId, hasStaticUserToken } = await import("../platforms/twitch-utils.ts");
		const before = { ...process.env };
		try {
			delete process.env.TWITCH_USER_TOKEN;
			process.env.TWITCH_CLIENT_ID = "app";
			assert.equal(hasStaticUserToken(), false);
			assert.equal(getUserClientId(), "app");

			process.env.TWITCH_USER_TOKEN = "tok";
			process.env.TWITCH_USER_CLIENT_ID = "other";
			assert.equal(await getUserToken(), "tok");
			assert.equal(getUserClientId(), "other");

			delete process.env.TWITCH_USER_CLIENT_ID;
			assert.equal(getUserClientId(), "app");
		}
		finally {
			process.env = before;
		}
	});
});
