import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { formatApiEvent, formatGithubEvent, latestId, newEvents } from "../utils/github-events.ts";
import { evaluate, judge, REPEAT } from "../utils/selftest.ts";
import { watchedRepos } from "../crons/github-watch/index.ts";

const base = { repository: { full_name: "a/b" }, sender: { login: "bob" } };

describe("github-events", () => {
	it("formatiert interessante Events", () => {
		assert.equal(formatGithubEvent("star", { ...base, action: "created" }), "⭐ New star on 'a/b' by bob");
		assert.equal(formatGithubEvent("star", { ...base, action: "deleted" }), null);
		assert.equal(formatGithubEvent("fork", base), "🍴 'a/b' was forked by bob");
		assert.equal(formatGithubEvent("pull_request", { ...base, action: "closed", pull_request: { number: 3, title: "x", merged: false } }), null);
		assert.equal(formatGithubEvent("pull_request", { ...base, action: "closed", pull_request: { number: 3, title: "x", merged: true } }), "✅ Pull request merged on 'a/b': #3 x");
		assert.equal(formatGithubEvent("push", base), null);
		assert.equal(formatGithubEvent("star", {}), null);
	});

	it("Events-API: Typen, Erstlauf, Reihenfolge", () => {
		assert.equal(formatApiEvent({ id: "1", type: "WatchEvent", repo: { name: "a/b" }, actor: { login: "bob" } }), "⭐ New star on 'a/b' by bob");
		assert.equal(formatApiEvent({ id: "1", type: "PushEvent" }), null);
		const events = [{ id: "12", type: "x" }, { id: "9", type: "x" }, { id: "10", type: "x" }];
		assert.deepEqual(newEvents(events, null), []);
		assert.deepEqual(newEvents(events, "9").map(e => e.id), ["10", "12"]);
		assert.equal(latestId(events, "0"), "12");
		assert.equal(latestId([], "7"), "7");
	});

	it("Repo-Liste", () => {
		assert.deepEqual(watchedRepos("a/b, c/d ,kaputt,"), ["a/b", "c/d"]);
		assert.deepEqual(watchedRepos(""), []);
	});
});

describe("selftest", () => {
	it("Alarm erst nach zwei Fehlschlägen, dann Wiederholung und Entwarnung", () => {
		const s = { failures: 0, alerting: false, lastAlertAt: 0 };
		assert.equal(evaluate(s, false, 1000), null);
		assert.equal(evaluate(s, false, 2000), "alert");
		assert.equal(evaluate(s, false, 3000), null);
		assert.equal(evaluate(s, false, 2000 + REPEAT), "repeat");
		assert.equal(evaluate(s, true, 9), "recover");
		assert.equal(evaluate(s, true, 10), null);
	});

	it("bewertet Antworten", () => {
		assert.equal(judge({ reply: "alexmoderat: 12345" }, []), "");
		assert.equal(judge(null, []), "keine Antwort");
		assert.match(judge({ reply: "Something went wrong" }, []), /^Fehlerantwort/);
		assert.equal(judge(null, ["ok"]), "");
	});
});
