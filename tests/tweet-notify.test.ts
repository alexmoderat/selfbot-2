import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { agoTag, cleanHandle, cleanMessage, cleanTimes, formatTweetAlert, freshTweets, isStandalone } from "../utils/tweet-notify.ts";

const tweet = (id: string, text: string, createdAt: string) => ({ id, text, createdAt });

describe("tweet-notify", () => {
	it("Handles aus Links und Schreibweisen", () => {
		assert.equal(cleanHandle("@StreamDatabase"), "streamdatabase");
		assert.equal(cleanHandle("https://x.com/forsen/status/123"), "forsen");
		assert.equal(cleanHandle("twitter.com/xQc?s=20"), "xqc");
		assert.equal(cleanHandle(undefined), "");
	});

	it("Anzahl und Text bereinigen", () => {
		assert.deepEqual([cleanTimes("3"), cleanTimes("9"), cleanTimes("0"), cleanTimes("x"), cleanTimes(undefined)], [3, 5, 1, 1, 1]);
		assert.equal(cleanMessage("  a \n  b  "), "a b");
		assert.equal(cleanMessage("x".repeat(500)).length, 200);
	});

	it("nur eigene Tweets, nur neue und nicht zu alte, aelteste zuerst", () => {
		const now = Date.parse("2026-11-23T12:00:00Z");
		const tweets = [
			tweet("5", "neu", "2026-11-23T11:50:00Z"),
			tweet("4", "RT @x: nix", "2026-11-23T11:40:00Z"),
			tweet("3", "@jemand antwort", "2026-11-23T11:30:00Z"),
			tweet("2", "schon gesehen", "2026-11-23T11:20:00Z"),
			tweet("1", "zu alt", "2026-11-22T11:20:00Z"),
			tweet("6", "auch neu", "2026-11-23T11:55:00Z")
		];
		assert.equal(isStandalone(tweets[1]), false);
		assert.equal(isStandalone(tweets[2]), false);
		assert.deepEqual(freshTweets(tweets, new Set(["2"]), now).map(i => i.id), ["6", "5"]);
		assert.deepEqual(freshTweets(tweets, null, now), [], "Erstlauf meldet nichts");
	});

	it("Meldungstext mit Alter, Link und Zusatztext", () => {
		const now = Date.parse("2026-11-23T12:00:00Z");
		assert.equal(agoTag("2026-11-23T11:59:30Z", now), "[just now]");
		assert.equal(agoTag("2026-11-23T11:49:00Z", now), "[11min ago]");
		assert.equal(
			formatTweetAlert(["a", "b"], "forsen", tweet("99", "hi", "2026-11-23T11:49:00Z"), "DinkDonk", now),
			"@a @b — @forsen tweeted: hi [11min ago] https://x.com/forsen/status/99 DinkDonk"
		);
		assert.match(formatTweetAlert(["a"], "x", tweet("1", "y".repeat(300), "2026-11-23T11:49:00Z"), "", now), /…/);
	});
});
