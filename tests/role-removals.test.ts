import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseRemovals, reachedSince } from "../utils/role-removals.ts";

const entry = (extra: object = {}) => ({
	action: "REMOVED", role: "MODERATOR", date: "2026-11-27 23:50:22.370387",
	user: { login: "User_1" }, channel: { login: "Chan", isBanned: false }, ...extra
});

describe("role-removals", () => {
	it("nimmt nur entfernte Mods in nicht gebannten Channels", () => {
		assert.deepEqual(parseRemovals([entry()]), [{ channel: "chan", user: "user_1", removedAt: "2026-11-27 23:50:22.370" }]);
		assert.deepEqual(parseRemovals([
			entry({ action: "ADDED" }),
			entry({ role: "VIP" }),
			entry({ channel: { login: "chan", isBanned: true } })
		]), []);
	});

	it("verwirft ungueltige Logins und Daten", () => {
		assert.deepEqual(parseRemovals([
			entry({ user: { login: "a') --" } }),
			entry({ channel: null }),
			entry({ date: "2026-11-27' OR 1" })
		]), []);
	});

	it("blaettert nur bis zum Zeitfenster", () => {
		const since = new Date("2026-11-27T23:30:00Z");
		assert.equal(reachedSince([entry()], since), false);
		assert.equal(reachedSince([entry(), entry({ date: "2026-11-27 23:29:59" })], since), true);
		assert.equal(reachedSince([], since), true);
	});
});
