import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { agoTag, cleanHandle, cleanMessage, cleanTimes, formatTweetAlert, freshTweets, isStandalone, nextBatch } from "../utils/tweet-notify.ts";
import { parseTimeline } from "../utils/twitter-syndication.ts";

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

	it("Tweets aus der Einbettungs-Seite, neueste zuerst, ohne t.co-Links", () => {
		const entry = (id: string, text: string, createdAt: string) => ({ type: "tweet", content: { tweet: { id_str: id, full_text: text, created_at: createdAt } } });
		const data = { props: { pageProps: { timeline: { entries: [
			entry("1", "alt https://t.co/abc", "Sun Nov 01 10:00:00 +0000 2026"),
			entry("2", "neu", "Mon Nov 02 10:00:00 +0000 2026")
		] } } } };
		const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
		assert.deepEqual(parseTimeline(html).map(i => [i.id, i.text]), [["2", "neu"], ["1", "alt"]]);
		assert.throws(() => parseTimeline("Rate limit exceeded"), /Tweet-Liste/);
	});

	it("Accounts reihum in kleinen Paketen", () => {
		assert.deepEqual(nextBatch(["a", "b", "c", "d"], 3, 3), ["d", "a", "b"]);
		assert.deepEqual(nextBatch(["a"], 5, 3), ["a"]);
		assert.deepEqual(nextBatch([], 0, 3), []);
	});
});
