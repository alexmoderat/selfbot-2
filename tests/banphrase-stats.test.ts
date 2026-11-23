// Aus sb-v2 uebernommen (tests/banphrase-stats.test.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../utils/banphrase-stats.ts";

const NOW = Date.parse("2026-09-25T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000);
const phrases = [
	{ phrase: "streamboo", name: "seller bot 12", is_regex: 0, created_at: daysAgo(36), uuid: "5d8fec90-2580-4ae1-8582-28499a4a3493" },
	{ phrase: "twitch\\s*\\.\\s*ad\\b", name: null, is_regex: 1, created_at: daysAgo(22), uuid: "6f8563d2-0000-4000-8000-000000000000" },
	{ phrase: "buy followers", name: "Viewbot Services", is_regex: 0, created_at: daysAgo(36), uuid: "a011b62d-4839-4553-bc14-2fe19f4e185a" },
	{ phrase: "new phrase\n  with   spaces", name: "seller bot 1", is_regex: 0, created_at: daysAgo(3), uuid: "ffffffff-4839-4553-bc14-2fe19f4e185a" },
];
const triggers = [
	{ phrase: "STREAMBOO", hits: 291, firstHit: daysAgo(72), lastHit: daysAgo(0) }, // Gross/Klein egal; Treffer aelter als der Eintrag
	{ phrase: "twitch\\s*\\.\\s*ad\\b", hits: 23, lastHit: daysAgo(4) },
	{ phrase: "strea.boo", hits: 280, lastHit: daysAgo(1) },                  // nicht in der globalen Liste (Preset)
	{ phrase: "kick.com", hits: 43, lastHit: daysAgo(9) },
];

test("buildReport: Zusammenfassung zaehlt Treffer, Ungenutzte und fremde Phrasen getrennt", () => {
	const { summary } = buildReport(phrases, triggers, NOW);
	assert.deepEqual(summary, { total: 4, withHits: 2, unused: 2, triggers: 314, shown: 2, otherPhrases: 2, otherTriggers: 323 });
});

test("buildReport: Treffer absteigend, letzter Treffer, Rate pro Tag, Kurz-ID, Typ", () => {
	const { text } = buildReport(phrases, triggers, NOW);
	const lines = text.split("\n");
	assert.equal(lines[0], "Global ban phrases — 2026-09-25");
	assert.match(lines[1], /^4 phrases, 314 matches in total, 2 with hits, 2 without hits\.$/);
	assert.match(lines[2], /^Plus 323 matches of 2 phrases that are not in this list/);
	const hit = lines.findIndex(l => l.includes("seller bot 12: streamboo"));
	assert.ok(hit > 0 && hit < lines.findIndex(l => l.includes("twitch\\s")), "meiste Treffer zuerst");
	assert.match(lines[hit], /291x\s+4\.04\/d\s+today\s+36d\s+5d8fec90\s+lit\s+seller bot 12: streamboo/);
	assert.match(text, /23x\s+1\.05\/d\s+4d ago\s+22d\s+6f8563d2\s+re/);
});

test("buildReport: Ungenutzte nach Alter, Whitespace zusammengezogen", () => {
	const { text } = buildReport(phrases, triggers, NOW);
	assert.ok(text.indexOf("buy followers") < text.indexOf("new phrase with spaces"));
	assert.match(text, /\s+0x\s+3d\s+ffffffff\s+lit\s+seller bot 1: new phrase with spaces/);
});

test("buildReport: fremde Phrasen (Preset/Channel) stehen in eigenem Abschnitt, sortiert", () => {
	const { text } = buildReport(phrases, triggers, NOW);
	const section = text.slice(text.indexOf("── Matches of phrases not in the global list (2)"));
	assert.ok(section.indexOf("strea.boo") < section.indexOf("kick.com"));
	assert.match(section, /280x\s+1d ago\s+strea\.boo/);
	assert.match(section, /43x\s+9d ago\s+kick\.com/);
	assert.ok(!section.includes("streamboo"), "globale Phrase nicht doppelt");
});

test("buildReport: minUnusedDays filtert nur die Ungenutzten-Liste, Zusammenfassung bleibt", () => {
	const { text, summary } = buildReport(phrases, triggers, NOW, 30);
	assert.equal(summary.unused, 2);
	assert.equal(summary.shown, 1);
	assert.match(text, /Without hits and older than 30 days \(1 of 2\)/);
	assert.ok(text.includes("buy followers") && !text.includes("new phrase"));
	assert.match(buildReport(phrases, triggers, NOW, 999).text, /\(0 of 2\)[\s\S]*\(none\)/);
});

test("buildReport: fehlende Felder, keine Treffer, lange Phrasen brechen nichts", () => {
	const long = "x".repeat(300);
	const { text, summary } = buildReport([{ phrase: long }, { phrase: "a", created_at: "kaputt" }], [], NOW);
	assert.equal(summary.unused, 2);
	assert.equal(summary.otherPhrases, 0);
	assert.ok(text.includes(`${"x".repeat(89)}…`) && !text.includes("x".repeat(91)));
	assert.match(text, /\s+0d\s+\?\s+lit\s+a/);
	assert.match(text, /not in the global list \(0\)[\s\S]*\(none\)/);
});
