import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
	APP_SEND_RETRY,
	FORBIDDEN_SUBSCRIPTION_RETRY,
	filterRetryDue,
	subscriptionKey,
	shouldSendAsApp,
	findMissingSubscriptions,
	getChannelSubscriptionDefinitions,
	isChatMessageEvent,
	isEventSubTimestampFresh,
	resolveRefreshToken,
	stripReplyMention,
	verifyEventSubSignature,
	type SubscriptionData
} from "../platforms/twitch-utils.ts";

const sign = (secret: string, id: string, ts: string, body: string) => (
	`sha256=${createHmac("sha256", secret).update(id + ts + body).digest("hex")}`
);

describe("verifyEventSubSignature", () => {
	const secret = "0123456789abcdef";
	const id = "msg-1";
	const ts = "2026-10-23T12:00:00Z";
	const body = "{\"a\":1}";

	it("akzeptiert eine korrekte Signatur", () => {
		assert.equal(verifyEventSubSignature(secret, id, ts, body, sign(secret, id, ts, body)), true);
	});

	it("lehnt veraenderten Body, falsches Secret und Muell ab", () => {
		assert.equal(verifyEventSubSignature(secret, id, ts, "{\"a\":2}", sign(secret, id, ts, body)), false);
		assert.equal(verifyEventSubSignature(secret, id, ts, body, sign("otherSecret123", id, ts, body)), false);
		assert.equal(verifyEventSubSignature(secret, id, ts, body, "sha256=abc"), false);
		assert.equal(verifyEventSubSignature(secret, id, ts, body, ""), false);
	});
});

describe("isEventSubTimestampFresh", () => {
	const now = Date.parse("2026-10-23T12:00:00Z");
	it("akzeptiert bis 10 Minuten, lehnt Aelteres und Unsinn ab", () => {
		assert.equal(isEventSubTimestampFresh("2026-10-23T11:55:00Z", now), true);
		assert.equal(isEventSubTimestampFresh("2026-10-23T11:49:00Z", now), false);
		assert.equal(isEventSubTimestampFresh("kaputt", now), false);
	});
});

describe("resolveRefreshToken", () => {
	it("nutzt den rotierten Token nur, solange .env unveraendert ist", () => {
		assert.equal(resolveRefreshToken("env1", null), "env1");
		assert.equal(resolveRefreshToken("env1", { source: "env1", current: "rot1" }), "rot1");
		// neue OAuth-Runde mit neuen Scopes: .env gewinnt (Supibot-Falle)
		assert.equal(resolveRefreshToken("env2", { source: "env1", current: "rot1" }), "env2");
	});
});

describe("findMissingSubscriptions", () => {
	const callback = "https://example.com/hook";
	const wanted = getChannelSubscriptionDefinitions("100", "200");
	const make = (type: string, condition: Record<string, string>, extra: Partial<SubscriptionData> = {}): SubscriptionData => ({
		id: type, status: "enabled", type, version: "1", condition,
		transport: { method: "webhook", callback }, ...extra
	});

	it("findet alles, wenn nichts existiert", () => {
		assert.equal(findMissingSubscriptions(wanted, [], callback).length, 4);
	});

	it("erkennt vorhandene Abos und ignoriert fremde Callbacks und deaktivierte", () => {
		const existing = [
			make("channel.chat.message", { broadcaster_user_id: "100", user_id: "200" }),
			make("stream.online", { broadcaster_user_id: "100" }, { transport: { method: "webhook", callback: "https://other" } }),
			make("stream.offline", { broadcaster_user_id: "100" }, { status: "webhook_callback_verification_failed" })
		];

		const missing = findMissingSubscriptions(wanted, existing, callback).map(i => i.type);
		assert.deepEqual(missing, ["stream.online", "stream.offline", "channel.chat.notification"]);
	});
});

describe("Chat-Events", () => {
	it("erkennt gueltige channel.chat.message-Events", () => {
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

describe("Bot-Badge-Senden", () => {
	it("App-Token zuerst, nach 403 eine Stunde per User-Token", () => {
		const now = 1_000_000;
		const blocked = new Map([["1", now + APP_SEND_RETRY], ["2", now - 1]]);
		assert.equal(shouldSendAsApp(blocked, "1", now), false);
		assert.equal(shouldSendAsApp(blocked, "2", now), true);
		assert.equal(shouldSendAsApp(blocked, "3", now), true);
		assert.equal(shouldSendAsApp(blocked, "1", now + APP_SEND_RETRY), true);
	});
});

describe("403-Rueckversuch fuer EventSub-Abos", () => {
	it("Schluessel unabhaengig von der Reihenfolge der Bedingung", () => {
		assert.equal(
			subscriptionKey({ type: "channel.chat.message", condition: { user_id: "9", broadcaster_user_id: "1" } }),
			subscriptionKey({ type: "channel.chat.message", condition: { broadcaster_user_id: "1", user_id: "9" } })
		);
	});

	it("abgelehnte Abos erst nach 6 h wieder, andere sofort", () => {
		const now = 1_000_000;
		const [chat, notification] = getChannelSubscriptionDefinitions("1", "9");
		const forbidden = new Map([[subscriptionKey(chat), now + FORBIDDEN_SUBSCRIPTION_RETRY]]);
		assert.deepEqual(filterRetryDue([chat, notification], forbidden, now), [notification]);
		assert.deepEqual(filterRetryDue([chat], forbidden, now + FORBIDDEN_SUBSCRIPTION_RETRY), [chat]);
	});
});
