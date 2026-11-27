import { test } from "node:test";
import assert from "node:assert/strict";
import { formatModStats, sumModStats } from "../utils/mod-stats.ts";

test("sumModStats zaehlt Partner und Affiliates und addiert die Follower", () => {
	assert.deepEqual(
		sumModStats(["partner", "affiliate", "", "affiliate"], [1000, 25, 3, 0]),
		{ partners: 1, affiliates: 2, followers: 1028 }
	);
});

test("formatModStats schreibt Einzahl, Mehrzahl und Tausendertrennung", () => {
	assert.equal(
		formatModStats({ partners: 1, affiliates: 65, followers: 231464 }),
		"1 partner, 65 affiliates, 231,464 total followers"
	);
});
