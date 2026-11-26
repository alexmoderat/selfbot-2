import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { totalViewers } from "../commands/whoislive/index.ts";

describe("whoislive", () => {
	it("haengt die Summe aller Viewer an", () => {
		const startedAt = "2026-11-26T10:00:00Z";
		assert.equal(totalViewers([{ login: "a", startedAt, viewers: 160 }, { login: "b", startedAt, viewers: 7 }, { login: "c", startedAt }]), " --- TOTAL Viewers : [167]");
	});
});
