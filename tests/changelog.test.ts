import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { excerpt, formatChangelog, newEntries, parseFeed } from "../utils/changelog.ts";

const FEED = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Twitch Developers Changelog</title>
<item><title>Changelog 2026-11-24</title><link>https://dev.twitch.tv/docs/change-log/#2026-11-24</link>
<guid isPermaLink="false">https://dev.twitch.tv/docs/changelog/#2026-11-24</guid>
<description>&lt;p&gt;Corrections were made to various EventSub references: Hype Train Begin now lists mythic as a type value. More text follows here.&lt;/p&gt;</description></item>
<item><title>Changelog 2026-11-10</title><link>https://dev.twitch.tv/docs/change-log/#2026-11-10</link>
<guid isPermaLink="false">https://dev.twitch.tv/docs/changelog/#2026-11-10</guid><description>Short entry.</description></item>
<item><title>Changelog 2026-11-04</title><link>https://dev.twitch.tv/docs/change-log/#2026-11-04</link>
<guid isPermaLink="false">https://dev.twitch.tv/docs/changelog/#2026-11-04</guid><description>Third.</description></item></channel></rss>`;

describe("changelog", () => {
	it("liest den Feed (neueste zuerst, HTML entfernt, Auszug)", () => {
		const entries = parseFeed(FEED);
		assert.equal(entries.length, 3);
		assert.equal(entries[0].title, "Changelog 2026-11-24");
		assert.equal(entries[0].link, "https://dev.twitch.tv/docs/change-log/#2026-11-24");
		assert.equal(entries[0].key, "https://dev.twitch.tv/docs/changelog/#2026-11-24");
		assert.equal(entries[0].summary, "Corrections were made to various EventSub references: Hype Train Begin now lists mythic as a type value.");
		assert.equal(parseFeed("kein Feed").length, 0);
	});

	it("Erstlauf meldet nichts, danach nur Neues (aelteste zuerst)", () => {
		const entries = parseFeed(FEED);
		assert.deepEqual(newEntries(entries, null), []);
		assert.deepEqual(newEntries(entries, new Set([entries[1].key, entries[2].key])).map(i => i.title), ["Changelog 2026-11-24"]);
		assert.deepEqual(newEntries(entries, new Set([entries[2].key])).map(i => i.title), ["Changelog 2026-11-10", "Changelog 2026-11-24"]);
		assert.deepEqual(newEntries(entries, new Set(entries.map(i => i.key))), []);
	});

	it("Meldung mit Auszug, Link und eigenem Text; Auszug wird gekuerzt", () => {
		const [entry] = parseFeed(FEED);
		assert.equal(formatChangelog(entry), `Twitch Developer Changelog 2026-11-24: ${entry.summary} https://dev.twitch.tv/docs/change-log/#2026-11-24`);
		assert.ok(formatChangelog(entry, "PogChamp").endsWith(" PogChamp"));
		assert.equal(excerpt("a".repeat(400)).length, 180);
		assert.equal(excerpt("Kurz."), "Kurz.");
	});
});
