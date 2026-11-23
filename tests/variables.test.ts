import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { VARIABLES, formatLiveList, formatRecordDate, ordinal, registerVariable, resolveVariables } from "../utils/variables.ts";
import { availableText, oneLine, rolesOf } from "../utils/user-data.ts";

registerVariable("t_name", async () => "ninou2");
registerVariable("t_zero", async () => "0");
registerVariable("t_empty", async () => "");
registerVariable("t_title", async () => "{if t_name}boese{/if}");
let calls = 0;
registerVariable("t_count", async () => String(++calls));

describe("resolveVariables", () => {
	it("setzt Variablen ein und laesst unbekannte stehen", async () => {
		assert.equal(await resolveVariables("hi {t_name}, {unbekannt} {arg1}", ["@Foo"]), "hi ninou2, {unbekannt} foo");
		assert.equal(await resolveVariables("{args}", ["a", "b"]), "a b");
		assert.equal(await resolveVariables("{arg2}", ["a"]), "");
	});

	it("Bedingungen: wahr/falsch, else, Vergleich, verneint, verschachtelt", async () => {
		assert.equal(await resolveVariables("{if t_name}ja{else}nein{/if}", []), "ja");
		assert.equal(await resolveVariables("{if t_empty}ja{else}nein{/if}", []), "nein");
		assert.equal(await resolveVariables("{if t_zero}ja{else}nein{/if}", []), "nein", "0 ist falsch");
		assert.equal(await resolveVariables("{if t_name=ninou2}gleich{else}anders{/if}", []), "gleich");
		assert.equal(await resolveVariables("{if t_name!=ninou2}x{else}y{/if}", []), "y");
		assert.equal(await resolveVariables("{if t_name}a{if t_empty}b{else}c{/if}d{/if}", []), "acd");
		assert.equal(await resolveVariables("{if t_empty}nur ja{/if}!", []), "!");
	});

	it("jede Variable einmal je Aufruf, Werte werden nie als Vorlage gelesen", async () => {
		calls = 0;
		assert.equal(await resolveVariables("{t_count} {t_count} {t_count}", []), "1 1 1");
		assert.equal(await resolveVariables("{t_title}", []), "{if t_name}boese{/if}");
	});

	it("eingebaute Gruppen sind angemeldet", () => {
		for (const name of ["arg1", "args", "bot_url", "si_kind", "si_viewers", "u_kind", "u_login", "top_games", "ts_list", "live_list"]) {
			assert.equal(typeof VARIABLES[name], "function", name);
		}
	});
});

describe("Formatierung", () => {
	it("Live-Liste: Stunden abgerundet, unter einer Stunde Minuten, laengste zuerst", () => {
		const now = Date.parse("2026-11-23T12:00:00Z");
		const list = formatLiveList([
			{ login: "b", startedAt: "2026-11-23T11:45:00Z" },
			{ login: "a", startedAt: "2026-11-23T09:30:00Z" },
			{ login: "c", startedAt: "2026-11-23T11:45:00Z" }
		], now);
		assert.deepEqual(list, ["@a [2h]", "@b [15m]", "@c [15m]"]);
	});

	it("Ordnungszahlen und Rekord-Datum", () => {
		assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
		assert.equal(formatRecordDate("2026-11-18T16:02:00Z"), "the 18th november 2026 at 16:02 UTC");
	});

	it("user-data: Rollen, Einzeiler, Namens-Hinweis", () => {
		assert.equal(rolesOf({ isPartner: true, isStaff: true } as never, "User"), "Partner, Staff");
		assert.equal(rolesOf(null, "none"), "none");
		assert.equal(oneLine("  a \n  b  "), "a b");
		assert.equal(availableText(true), " · name is available!");
		assert.equal(availableText(null), "");
	});
});
