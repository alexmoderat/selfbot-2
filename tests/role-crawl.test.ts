import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { backoffMs, buildBatchQuery, isLogin, isRejection, nextCursor, toMembers } from "../utils/role-crawl.ts";

describe("role-crawl", () => {
	it("baut eine Abfrage mit Alias je Channel", () => {
		const query = buildBatchQuery(["a", "b"]);
		assert.match(query, /c0: user\(login: "a"\)/);
		assert.match(query, /c1: user\(login: "b"\)/);
		assert.equal(isLogin('a") { x'), false);
	});

	it("erkennt weitere Seiten und unvollstaendige Listen", () => {
		assert.equal(nextCursor({ edges: [{ cursor: "x" }], pageInfo: { hasNextPage: false } }), undefined);
		assert.equal(nextCursor({ edges: [{ cursor: "x" }], pageInfo: { hasNextPage: true } }), "x");
		assert.equal(nextCursor({ edges: [{ cursor: "" }], pageInfo: { hasNextPage: true } }), null);
	});

	it("liest Mitglieder und laesst Eintraege ohne Login weg", () => {
		assert.deepEqual(toMembers([{ grantedAt: "2026-01-01T00:00:00Z", node: { id: "1", login: "Abc" } }, { node: null }, null]), [{ login: "abc", id: "1", grantedAt: "2026-01-01T00:00:00Z" }]);
	});

	it("stoppt bei Ablehnung, pausiert sonst immer laenger", () => {
		assert.equal(isRejection(200, ["unauthenticated"]), true);
		assert.equal(isRejection(401, []), true);
		assert.equal(isRejection(200, ["failed integrity check"]), true);
		assert.equal(isRejection(200, ["service timeout"]), false);
		assert.equal(backoffMs(1), 300_000);
		assert.equal(backoffMs(3), 1_200_000);
	});
});
