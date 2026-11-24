import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { MAX_ANSWER, MAX_TURNS, PART_SIZE, WINDOW_MS, activeTurns, answerQuestion, cleanAnswer, clearConversations, extractAnswer, rememberTurn, splitAnswer } from "../utils/ask.ts";

describe("ask: Antwort aufbereiten", () => {
	it("Antworttext aus der Gemini-Antwort, Gedanken-Teile und Leeres fallen weg", () => {
		const body = { candidates: [{ content: { parts: [{ text: "denke...", thought: true }, { text: "Hallo" }, { text: "Welt" }] } }] };
		assert.equal(extractAnswer(body), "Hallo Welt");
		assert.equal(extractAnswer({ candidates: [{ content: { parts: [{ text: "  " }] } }] }), null);
		assert.equal(extractAnswer({}), null);
		assert.equal(extractAnswer(null), null);
	});

	it("eine Zeile ohne Markdown, gekuerzt mit …", () => {
		assert.equal(cleanAnswer("**Fett** und `Code`\n\nund   mehr #"), "Fett und Code und mehr");
		const long = cleanAnswer("wort ".repeat(1000));
		assert.ok(long.length <= MAX_ANSWER);
		assert.ok(long.endsWith("…"));
	});

	it("an Wortgrenzen in Stuecke teilen", () => {
		assert.deepEqual(splitAnswer("kurz"), ["kurz"]);
		const parts = splitAnswer("wort ".repeat(300));
		assert.ok(parts.length > 1);
		assert.ok(parts.every(i => i.length <= PART_SIZE));
		assert.equal(parts.join(" "), "wort ".repeat(300).trim());
		assert.deepEqual(splitAnswer("x".repeat(PART_SIZE + 10)).map(i => i.length), [PART_SIZE, 10], "ohne Leerzeichen hart geteilt");
	});
});

describe("ask: Gespraech", () => {
	it("laeuft 5 Minuten, haengt an oder beginnt neu, behaelt hoechstens 6 Beitraege", () => {
		clearConversations();
		const t0 = 1_000_000;
		assert.deepEqual(activeTurns("u", t0), []);
		rememberTurn("u", "f1", "a1", { now: t0 });
		assert.equal(activeTurns("u", t0 + WINDOW_MS - 1).length, 1);
		rememberTurn("u", "f2", "a2", { keep: true, now: t0 + 1000 });
		assert.deepEqual(activeTurns("u", t0 + 2000).map(i => i.question), ["f1", "f2"]);
		rememberTurn("u", "neu", "a", { now: t0 + 3000 });
		assert.deepEqual(activeTurns("u", t0 + 3000).map(i => i.question), ["neu"], "ohne keep neu");
		assert.deepEqual(activeTurns("u", t0 + 3000 + WINDOW_MS + 1), [], "nach 5 Minuten vorbei");
		for (let i = 0; i < 10; i++) {
			rememberTurn("v", `f${i}`, "a", { keep: true, now: t0 + i });
		}
		assert.equal(activeTurns("v", t0 + 20).length, MAX_TURNS);
		clearConversations();
	});
});

describe("ask: Eingabepruefung", () => {
	it("ohne Frage, zu lang und ohne API-Schluessel", async () => {
		const saved = process.env.GEMINI_API_KEY;
		delete process.env.GEMINI_API_KEY;
		try {
			const base = { display: "alex", userKey: "1", invocation: "%ask", continueChat: false };
			assert.deepEqual(await answerQuestion({ ...base, question: "  " }), ["@alex, Usage: %ask <question>"]);
			assert.match((await answerQuestion({ ...base, question: "x".repeat(501) }))[0], /too long/);
			assert.deepEqual(await answerQuestion({ ...base, question: "hallo" }), ["@alex, the AI isn't set up yet."]);
		}
		finally {
			if (saved !== undefined) {
				process.env.GEMINI_API_KEY = saved;
			}
		}
	});
});
