// PubSub: Frame-Parser und Topic-Hilfen ohne Verbindung
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { channelTopics, parsePubSubFrame, parseTopic } from "../singletons/pubsub.ts";

describe("PubSub", () => {
	it("MESSAGE: Nutzlast steckt als JSON-String in data.message", () => {
		const raw = JSON.stringify({ type: "MESSAGE", data: { topic: "video-playback-by-id.55", message: JSON.stringify({ type: "stream-up", server_time: 1 }) } });
		assert.deepEqual(parsePubSubFrame(raw), { type: "MESSAGE", topic: "video-playback-by-id.55", payload: { type: "stream-up", server_time: 1 } });
	});

	it("RESPONSE mit Nonce und Fehler, PONG, Muell", () => {
		assert.deepEqual(parsePubSubFrame('{"type":"RESPONSE","nonce":"n1","error":"ERR_BADAUTH"}'), { type: "RESPONSE", nonce: "n1", error: "ERR_BADAUTH" });
		assert.equal(parsePubSubFrame('{"type":"PONG"}')?.type, "PONG");
		assert.equal(parsePubSubFrame("kein json"), null);
		assert.equal(parsePubSubFrame("{}"), null);
	});

	it("Topics: Satz je Channel und Zerlegung", () => {
		const topics = channelTopics("1", "2");
		assert.ok(topics.includes("chat_moderator_actions.1.2"));
		assert.ok(topics.includes("video-playback-by-id.2"));
		assert.deepEqual(parseTopic("automod-queue.1.2"), { prefix: "automod-queue", broadcasterId: "2" });
		assert.deepEqual(parseTopic("raid.2"), { prefix: "raid", broadcasterId: "2" });
	});
});

describe("PubSub-Token je Topic", () => {
	it("Moderator-Topics brauchen das Web-Token, offene nicht", async () => {
		const { needsWebToken } = await import("../singletons/pubsub.ts");
		assert.equal(needsWebToken("chat_moderator_actions.1.2"), true);
		assert.equal(needsWebToken("chatrooms-user-v1.1"), true);
		assert.equal(needsWebToken("video-playback-by-id.2"), false);
		assert.equal(needsWebToken("raid.2"), false);
	});
});
