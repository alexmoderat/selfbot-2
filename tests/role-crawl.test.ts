import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { backoffMs, buildBatchQuery, buildIdQuery, renamedTo, pickNewChannels, formatMissing, formatProgress, formatRole, isLogin, isRejection, nextCursor, toMembers } from "../utils/role-crawl.ts";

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

	it("findet Umbenennungen ueber die ID", () => {
		assert.match(buildIdQuery(["1", "2"]), /r1: user\(id: "2"\) \{ login \}/);
		assert.equal(renamedTo("alt", { login: "Neu" }), "neu");
		assert.equal(renamedTo("alt", { login: "alt" }), null);
		assert.equal(renamedTo("alt", null), null);
	});

	it("waehlt nur neue, gueltige Channels aus Live-Streams", () => {
		const streams = [{ user_login: "Bekannt", user_id: "1" }, { user_login: "neu", user_id: "2" }, { user_login: "neu", user_id: "2" }, { user_login: "" }, { user_login: "auch_neu" }, { user_login: "drittes" }];
		assert.deepEqual(pickNewChannels(streams, new Set(["bekannt"]), 2), [{ login: "neu", id: "2" }, { login: "auch_neu", id: null }]);
		assert.deepEqual(pickNewChannels(streams, new Set(), 0), []);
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

	it("formatiert Aenderungen und Sperren fuer die Konsole", () => {
		assert.equal(formatRole("mod", { count: 2, added: ["a"], removed: ["b"], complete: true }), "2 Mods (neu: a | weg: b)");
		assert.equal(formatRole("vip", { count: 0, added: [], removed: [], complete: false }), "0 VIPs (unvollstaendig)");
		assert.match(formatRole("mod", { count: 12, added: Array.from({ length: 12 }, (_, i) => `u${i}`), removed: [], complete: true }), /u9 und 2 weitere\)$/);
		assert.equal(formatMissing({ banned: true, banReason: "TOS_INDEFINITE" }), "gebannt (unbefristet)");
		assert.equal(formatMissing(undefined), "keine Daten von Twitch");
	});

	it("formatiert den Fortschritt", () => {
		assert.equal(
			formatProgress({ open: 750, total: 1000, channels: 40, missing: 210, renamed: 5, entries: 900, removed: 3, incomplete: 0 }, new Date("2026-11-26T15:04:05Z")),
			"[role-crawl] 15:04:05 UTC · 250/1000 Channels (25.0 %) · seit Start: 40 gelesen, 210 nicht gefunden, 5 umbenannt, 900 Mods/VIPs, 3 entfernt, 0 unvollstaendig"
		);
	});
});
