import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { channelDataSchema, userDataSchema } from "../classes/custom-data-properties.ts";
import { dataEntries, formatDate, importedMode, loggingSet, pgColumnOf, sqlValue } from "../utils/migration.ts";

const escape = (text: string) => text.replaceAll("'", "''");

describe("Migration: Spaltennamen", () => {
	it("MariaDB-Spalte -> Postgres-Spalte", () => {
		assert.equal(pgColumnOf("ID"), "_id");
		assert.equal(pgColumnOf("User_ID"), "userId");
		assert.equal(pgColumnOf("Ignore_VIP"), "ignoreVip");
		assert.equal(pgColumnOf("Mod_Only"), "modOnly");
		assert.equal(pgColumnOf("First_Seen_At"), "firstSeenAt");
		assert.equal(pgColumnOf("Name"), "name");
		assert.equal(pgColumnOf("Channel_ID"), "channelId");
	});
});

describe("Migration: Werte", () => {
	it("Datum in UTC, DATE ohne Uhrzeit", () => {
		const date = new Date("2026-11-23T18:08:11.915Z");
		assert.equal(formatDate(date), "2026-11-23 18:08:11.915");
		assert.equal(formatDate(date, true), "2026-11-23");
		assert.equal(sqlValue(date, { name: "x", type: "date" }, escape), "'2026-11-23'");
		assert.equal(sqlValue(date, { name: "x", type: "datetime" }, escape), "'2026-11-23 18:08:11.915'");
	});

	it("NULL, Zahlen, Booleans, Text mit Hochkomma, JSON", () => {
		const column = { name: "x", type: "varchar" };
		assert.equal(sqlValue(null, column, escape), "NULL");
		assert.equal(sqlValue(undefined, column, escape), "NULL");
		assert.equal(sqlValue(5, column, escape), "5");
		assert.equal(sqlValue(Number.NaN, column, escape), "NULL");
		assert.equal(sqlValue(true, column, escape), "1");
		assert.equal(sqlValue(false, column, escape), "0");
		assert.equal(sqlValue("it's", column, escape), "'it''s'");
		assert.equal(sqlValue({ a: 1 }, column, escape), "'{\"a\":1}'");
		assert.equal(sqlValue(new Date("invalid"), column, escape), "NULL");
	});
});

describe("Migration: Channels", () => {
	it("Mode: inactive als Standard, read nur fuer aktive, keep uebernimmt", () => {
		assert.equal(importedMode("Moderator", "inactive"), "Inactive");
		assert.equal(importedMode("Moderator", "read"), "Read");
		assert.equal(importedMode("Inactive", "read"), "Inactive");
		assert.equal(importedMode("Moderator", "keep"), "Moderator");
		assert.equal(importedMode("Write", "keep"), "Write");
		assert.equal(importedMode("Unsinn", "keep"), "Inactive");
		assert.equal(importedMode(null, "keep"), "Inactive");
	});

	it("Logging als SET-Wert", () => {
		assert.equal(loggingSet(["Lines", "Meta"]), "Lines,Meta");
		assert.equal(loggingSet(["Meta"]), "Meta");
		assert.equal(loggingSet(["Lines", "Quatsch", 5]), "Lines");
		assert.equal(loggingSet(null), "");
	});

	it("Daten-JSON: bekannte Eigenschaften, unbekannte und falsche Typen werden gemeldet", () => {
		const { entries, skipped } = dataEntries({ autobanDisabled: false, autobanCountBase: 6, gibtEsNicht: 1, autobanPromoDisabled: "ja", leer: null }, channelDataSchema);
		assert.deepEqual(entries, [{ property: "autobanDisabled", value: "false" }, { property: "autobanCountBase", value: "6" }]);
		assert.equal(skipped.length, 2);
		assert.ok(skipped.some(i => i.startsWith("gibtEsNicht")));
		assert.ok(skipped.some(i => i.startsWith("autobanPromoDisabled")));
	});

	it("User-Daten: Objekte als JSON, Arrays/leere Daten nicht", () => {
		const { entries } = dataEntries({ administrator: true, timezone: "UTC+1" }, userDataSchema);
		assert.deepEqual(entries.map(i => i.property), ["administrator", "timezone"]);
		assert.deepEqual(dataEntries(null, userDataSchema).entries, []);
		assert.deepEqual(dataEntries([1], userDataSchema).entries, []);
	});
});
