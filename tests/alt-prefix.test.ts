import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ALT_PREFIX, parseInvocation } from "../utils/invocation.ts";

describe("Zweit-Prefix", () => {
	it("\"!\" erkennt no-prefix-Commands, der Bot-Prefix \"sb\" alle", () => {
		const noPrefix = (name: string) => name === "ping";
		assert.equal(parseInvocation("!ping", "sb", noPrefix)?.usedPrefix, ALT_PREFIX);
		assert.equal(parseInvocation("sb ping", "sb", noPrefix)?.invocation, "ping");
		assert.equal(parseInvocation("!other", "sb", noPrefix)?.altOnly, true);
	});
});
