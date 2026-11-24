import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CHUNK_LIMIT, formatBadge, formatEmote, formatMany, formatWindow, newItems } from "../utils/badge-alerts.ts";
import { activeWindows, eventStatus, parseBadges, parseEmotes, parseEventEnd, parseEvents, parseGlobalTweet, parseGqlBadges, parseTweets, parseWindows, requirementOf } from "../utils/streamdatabase.ts";
import { formatRecent, mergeRecent, parseCount } from "../commands/badgeinfo/index.ts";

const page = (props: Record<string, unknown>) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: props } })}</script></html>`;

describe("streamdatabase: Seiten", () => {
	it("Badges: entfernte fallen weg, Schluessel set_id:version", () => {
		const html = page({ initialTwitchGlobalBadges: [
			{ current: { set_id: "gold", version: { id: "1", title: "Gold", description: "Shiny" } }, added_at: "2026-11-01" },
			{ current: { set_id: "old", version: { id: "1" } }, removed: true },
			{ current: { set_id: "x", version: { id: 0 } } }
		] });
		assert.deepEqual(parseBadges(html).map(i => i.key), ["gold:1", "x:0"]);
		assert.equal(parseBadges(html)[0].description, "Shiny");
		assert.throws(() => parseBadges("<html></html>"), /NEXT_DATA/);
		assert.throws(() => parseBadges(page({})), /Badge-Liste/);
	});

	it("Emotes und GQL-Badges", () => {
		assert.deepEqual(parseEmotes(page({ twitchGlobalEmotes: [{ current: { id: 7, name: "Kappa" } }, { current: { id: 8, name: "X" }, removed: true }] })), [{ key: "7", title: "Kappa" }]);
		const gql = { data: { badges: [{ setID: "a", version: "1", title: "A", description: "d", user: null }, { setID: "b", version: "1", user: { id: "9" } }] } };
		assert.deepEqual(parseGqlBadges(gql).map(i => i.key), ["a:1"]);
		assert.throws(() => parseGqlBadges({}), /fehlt/);
	});
});

describe("streamdatabase: Aktionen", () => {
	const events = { data: [{
		title: "Cool Event", start_at_date: "2026-11-23", end_at_date: "2026-11-24", end_at_time: "21:59",
		twitch_global_badges: [{ current: { set_id: "evt", version: { id: "1", title: "Evt Badge" } }, availability: [{ watch: true, watch_minutes: 30, subscription: true }] }]
	}, { hidden: true, twitch_global_badges: [{ current: { set_id: "h", version: { id: "1" } }, availability: [{}] }] }] };

	it("Anforderung, Ende und Zeitfenster", () => {
		assert.equal(requirementOf({ watch: true, watch_minutes: 30, subscription: true, bits: true }), "watch 30 min / sub / cheer bits");
		assert.equal(requirementOf({}), "");
		assert.deepEqual(parseEvents(events).get("evt:1"), { how: "watch 30 min / sub", until: "2026-11-24", event: "Cool Event" });
		const windows = parseWindows(events);
		assert.equal(windows.length, 1);
		assert.equal(windows[0].startMs, Date.parse("2026-11-23T00:00:00Z"));
		assert.equal(windows[0].endMs, Date.parse("2026-11-24T21:59:00Z"));
		assert.equal(activeWindows(windows, Date.parse("2026-11-23T12:00:00Z")).length, 1);
		assert.equal(activeWindows(windows, Date.parse("2026-11-25T00:00:00Z")).length, 0);
	});

	it("Meldungstext hat die Form des Tweets, daraus folgt [AVAILABLE!]/[ENDED!]", () => {
		const text = formatWindow(parseWindows(events)[0]);
		assert.equal(text, "Twitch global badge now available: Evt Badge [watch 30 min / sub] (Cool Event) The event ends November 24, 2026 at 21:59. (UTC)");
		assert.equal(parseEventEnd(text), Date.parse("2026-11-24T21:59:00Z"));
		assert.equal(eventStatus(text, Date.parse("2026-11-24T12:00:00Z")), "[AVAILABLE!]");
		assert.equal(eventStatus(text, Date.parse("2026-11-25T12:00:00Z")), "[ENDED!]");
		assert.equal(eventStatus("kein Ende", 0), null);
	});
});

describe("Tweets und Meldungen", () => {
	it("Tweets: neueste zuerst, ohne Angeheftete, Links entfernt", () => {
		const body = { data: { timeline: [
			{ id_str: "1", full_text: "alt https://t.co/abc", created_at: "2026-11-01T10:00:00Z" },
			{ id_str: "2", full_text: "neu", created_at: "2026-11-02T10:00:00Z" },
			{ id_str: "3", full_text: "pin", created_at: "2026-10-01T10:00:00Z", _probably_pinned: true }
		] } };
		assert.deepEqual(parseTweets(body).map(i => [i.id, i.text]), [["2", "neu"], ["1", "alt"]]);
		assert.throws(() => parseTweets({}), /Tweet-Liste/);
		assert.deepEqual(parseGlobalTweet("Twitch global badge added: Gold Badge"), { kind: "badge", what: "added", rest: "Gold Badge" });
		assert.equal(parseGlobalTweet("irgendwas"), null);
	});

	it("neue Eintraege, Einzel- und Sammelmeldung", () => {
		const items = [{ key: "a", title: "A", description: "", addedAt: null }, { key: "b", title: "B", description: "x", addedAt: null }];
		assert.deepEqual(newItems(items, new Set(["a"])).map(i => i.key), ["b"]);
		assert.deepEqual(newItems(items, null), [], "Erstlauf meldet nichts");
		assert.match(formatBadge(items[1], "DinkDonk"), /^New global Twitch badge: B - x \(https:\/\/www\.streamdatabase\.com\/twitch\/global-badges\) DinkDonk$/);
		assert.match(formatEmote({ key: "1", title: "Kappa" }), /^New global Twitch emote: Kappa/);
		assert.deepEqual(formatMany("badge", items), ["New global Twitch badges (2): A, B (https://www.streamdatabase.com/twitch/global-badges)"]);
		const many = formatMany("emote", Array.from({ length: 80 }, (_, i) => ({ key: String(i), title: `Emote${i}` })));
		assert.ok(many.length > 1);
		assert.ok(many.every(i => i.length < CHUNK_LIMIT + 120));
		assert.match(many[0], /\(1\/\d+\)/);
	});

	it("badgeinfo: Anzahl, Mischung nach Zeit, Formatierung", () => {
		assert.deepEqual([parseCount([]), parseCount(["3"]), parseCount(["99"]), parseCount(["x"]), parseCount(["0"])], [1, 3, 5, 1, 1]);
		const merged = mergeRecent([{ title: "B", at: "2026-11-02T00:00:00Z" }], [{ title: "E", at: "2026-11-03T00:00:00Z" }], 5, [{ title: "T", at: "2026-11-01T00:00:00Z", link: "u" }]);
		assert.deepEqual(merged.map(i => `${i.kind}:${i.title}`), ["emote:E", "badge:B", "tweet:T"]);
		const now = Date.parse("2026-11-03T01:00:00Z");
		assert.match(formatRecent([merged[0]], now), /^Last global Twitch emote: E \(1h 0min ago\)$/);
		assert.match(formatRecent(merged, now), /^Last 3 global Twitch infos: E .* \| B .* \| T/);
	});
});
