// EventSub-WebSocket: Frame-Parser ohne Verbindung
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseFrame } from "../platforms/eventsub-ws.ts";

describe("EventSub-WebSocket", () => {
	it("erkennt Welcome mit Session-ID", () => {
		const frame = parseFrame(JSON.stringify({ metadata: { message_type: "session_welcome" }, payload: { session: { id: "s1", keepalive_timeout_seconds: 30 } } }));
		assert.equal(frame?.payload.session?.id, "s1");
	});

	it("verwirft Muell und Frames ohne Typ", () => {
		assert.equal(parseFrame("x"), null);
		assert.equal(parseFrame("{}"), null);
		assert.equal(parseFrame(JSON.stringify({ metadata: {}, payload: {} })), null);
	});
});
