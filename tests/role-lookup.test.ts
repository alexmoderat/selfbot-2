import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatRoleLookup, groupRoles } from "../utils/role-lookup.ts";

describe("role-lookup", () => {
	it("gruppiert je Rolle, ohne Doppelte und sortiert", () => {
		const rows = [
			{ Channel_Login: "b", Role: "mod" as const },
			{ Channel_Login: "A", Role: "mod" as const },
			{ Channel_Login: "a", Role: "mod" as const },
			{ Channel_Login: "c", Role: "vip" as const }
		];
		assert.deepEqual(groupRoles(rows), { mod: ["a", "b"], vip: ["c"] });
	});

	it("nennt nur Mindestzahlen und laesst leere Rollen weg", () => {
		assert.equal(
			formatRoleLookup("x", [{ role: "mod", count: 1, url: "u" }, { role: "vip", count: 0, url: null }], 65_019),
			"x - Mod in at least 1 channel: u (own data, 65,019 channels checked)"
		);
		assert.equal(
			formatRoleLookup("x", [{ role: "mod", count: 2, url: "u" }, { role: "vip", count: 3, url: "v" }], 5),
			"x - Mod in at least 2 channels: u | VIP in at least 3 channels: v (own data, 5 channels checked)"
		);
		assert.equal(formatRoleLookup("x", [], 5), "I don't know of any mod or VIP roles for x (own data, 5 channels checked).");
	});
});
