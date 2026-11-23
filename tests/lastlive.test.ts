import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_TEMPLATE } from "../utils/lastlive-data.ts";
import { daysAgoWithDate, fmtShortDate } from "../utils/streamer-streak.ts";
import { registerVariable, resolveVariables } from "../utils/variables.ts";

const setLastLive = (data: Record<string, string>) => {
	for (const key of ["kind", "channel", "own", "start", "length", "prev", "year", "when", "ago", "date", "count", "sessions", "total", "dayword"]) {
		registerVariable(`ll_${key}`, async () => data[key] ?? "");
	}
};

describe("lastlive-Vorlage", () => {
	it("einzelner Stream", async () => {
		setLastLive({ kind: "single", channel: "ninou2", when: "november 22nd 2026 [18:00 to 21:30 UTC]", ago: "1 day ago 22/11/26", year: " [they streamed 300/365 soo far this year]" });
		assert.equal(
			await resolveVariables(DEFAULT_TEMPLATE.replace("{user}", "@a"), []),
			"@a, @ninou2 went live last time on november 22nd 2026 [18:00 to 21:30 UTC] (1 day ago 22/11/26) [they streamed 300/365 soo far this year]"
		);
	});

	it("live, nicht gefunden und ohne Daten", async () => {
		setLastLive({ kind: "live", channel: "xqc", start: "15:00", length: "2h 5m", prev: ", Last live before this current stream was on x", year: "" });
		assert.match(await resolveVariables(DEFAULT_TEMPLATE, []), /@xqc is live right now \[15:00 UTC to now, ⏱2h 5m\], Last live before/);

		setLastLive({ kind: "notfound", channel: "nope" });
		assert.match(await resolveVariables(DEFAULT_TEMPLATE, []), /no Twitch account named "nope" exists\./);

		setLastLive({ kind: "none", channel: "x", own: "this channel" });
		assert.match(await resolveVariables(DEFAULT_TEMPLATE, []), /no stream found for this channel/);
	});

	it("mehrere Streams am Tag", async () => {
		setLastLive({ kind: "multi", channel: "a", date: "november 22nd 2026", count: "2", sessions: "\"stream #1\" [..] , \"stream #2\" [..]", total: "5h", dayword: "that day", year: "" });
		assert.match(await resolveVariables(DEFAULT_TEMPLATE, []), /for "2" times : .* THEY streamed for a total of 5h that day\./);
	});

	it("Datumshelfer", () => {
		assert.equal(fmtShortDate("2026-11-10"), "10/11/26");
		assert.equal(daysAgoWithDate("2026-11-08", "2026-11-10"), "2 days ago 08/11/26");
		assert.equal(daysAgoWithDate("2026-11-10", "2026-11-10"), "today 10/11/26");
	});
});
