// Block 8 (Channel-Aktionen & Benachrichtigungen) - Ansage-Texte aus sb-v2, ohne Netz und DB
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { formatNotifyDuration, formatOfflineText, formatStreamingPart, formatTitleChange, gamesPlayedText } from "../singletons/notifications.ts";
import { DEFAULT_RAID_MESSAGE, DEFAULT_RAID_REMINDER, formatRaidText, raidPingMessages } from "../chat-modules/raid-notifier/index.ts";
import { REASON_TEXT } from "../crons/ban-watch/index.ts";

const MIN = 60_000;

describe("notify live", () => {
	it("Streamdauer: Stunden und Minuten, darunter mit Sekunden (ninou2, 27.08.2026)", () => {
		assert.equal(formatNotifyDuration(3 * 60 * MIN + 12 * MIN + 5000), "3h 12min");
		assert.equal(formatNotifyDuration(20 * MIN + 30_000), "20min 30s");
		assert.equal(formatNotifyDuration(0), "0min");
	});

	it("games played: Spiele mit Dauer, gleiche zusammengezaehlt (ninou2, 03./05.10.2026)", () => {
		const start = 1_800_000_000_000;
		const changes = [
			{ changedMs: start + 60 * MIN, game: "Gamble with your friends" },
			{ changedMs: start + 4 * 60 * MIN, game: "Slay the Spire II" }
		];
		assert.equal(
			gamesPlayedText(start, "Slay the Spire II", changes, start + 7 * 60 * MIN + 53 * MIN),
			"[Slay the Spire II] 4h 53min [Gamble with your friends] 3h"
		);
	});

	it("ohne Kategoriewechsel keine Aufschluesselung (ninou2, 13.10.2026: stand sonst doppelt da)", () => {
		assert.equal(gamesPlayedText(0, "Just Chatting", [], 20 * MIN), null);
		assert.equal(formatOfflineText("ninou2", null, "Just Chatting", 20 * MIN), "ninou2 is now offline! Last game played: [Just Chatting]. ⏱️They streamed for 20min ⏱️");
		assert.equal(formatOfflineText("ninou2", "[A] 1h [B] 2h", "B", null), "ninou2 is now offline! games played: [A] 1h [B] 2h.");
	});

	it("Titelzeile: Kategorie in Klammern (ninou2, 13.10.2026)", () => {
		assert.equal(formatStreamingPart({ title: "Part 6", gameName: "Darksiders" }), "Streaming (Darksiders) : Part 6");
		assert.equal(formatStreamingPart({ title: "Part 6", gameName: null }), "Part 6");
	});
});

describe("titlenotify", () => {
	it("pingt alle Abonnenten, Titel mit Leerzeichen in den Anfuehrungszeichen", () => {
		assert.equal(
			formatTitleChange(["alex", "bob"], "ninou2", " zzq title ", "Darksiders"),
			"@alex @bob — @ninou2 changed their title: \" zzq title \" (Category: Darksiders)"
		);
		assert.equal(formatTitleChange(["alex"], "x", "t", null), "@alex — @x changed their title: \" t \"");
	});
});

describe("Ansagen", () => {


	it("raid-notifier: hoechstens 10 Mentions pro Nachricht, Texte aus Vorlagen ({users}, {seconds})", () => {
		const users = Array.from({ length: 12 }, (_, i) => `u${i}`);
		const messages = raidPingMessages(users, DEFAULT_RAID_REMINDER);
		assert.equal(messages.length, 2);
		assert.match(messages[0], /^@u0 .* @u9 ⚡ Raid is happening! Type \+join to join! \( 20s Left Nails \)$/);
		assert.equal(messages[1], "@u10 @u11 ⚡ Raid is happening! Type +join to join! ( 20s Left Nails )");
		assert.equal(raidPingMessages(["zzq"], DEFAULT_RAID_MESSAGE)[0], "@zzq ⚡ Raid is happening! Type +join to join!");
		// Custom Command !raidping von ninou2 (25.10.2026)
		const ninou = "{users} ⚡ Raid is happening! Type +join to join! (if @ninou2 Is Live, you can join the raid at @norrskin, @forsen, @DeepDankDungeonBot channels)";
		assert.equal(raidPingMessages(["ninou2"], ninou)[0], "@ninou2 ⚡ Raid is happening! Type +join to join! (if @ninou2 Is Live, you can join the raid at @norrskin, @forsen, @DeepDankDungeonBot channels)");
		assert.equal(formatRaidText("{USERS} in {Seconds}s", ["a", "b"], 15), "@a @b in 15s");
	});

	it("ban-watch: Gruende englisch", () => {
		assert.equal(REASON_TEXT.DEACTIVATED, "Account deactivated");
		assert.equal(REASON_TEXT.TOS_TEMPORARY, "Terms of Service");
	});
});

describe("streaminfoschange", () => {
	it("Text woertlich nach ninou2 (27.10.2026)", async () => {
		const { formatStreamInfosChange } = await import("../commands/streaminfoschange/index.ts");
		assert.equal(
			formatStreamInfosChange("Darksiders: Warmastered Edition", "Darksiders WE, Full Playthrough part 07"),
			"the current stream infos are : /setgame Darksiders: Warmastered Edition /settitle Darksiders WE, Full Playthrough part 07"
		);
	});
});

describe("stream-infos-restore", () => {
	it("erkennt die eingefuegte !sic-Antwort (mit und ohne Vorspann)", async () => {
		const { parseStreamInfosLine } = await import("../chat-modules/stream-infos-restore/index.ts");
		const line = "the current stream infos are : /setgame Darksiders: Warmastered Edition /settitle Darksiders WE, Full Playthrough part 07";
		assert.deepEqual(parseStreamInfosLine(line), { game: "Darksiders: Warmastered Edition", title: "Darksiders WE, Full Playthrough part 07" });
		assert.deepEqual(parseStreamInfosLine("/setgame Just Chatting /settitle zzq"), { game: "Just Chatting", title: "zzq" });
		assert.equal(parseStreamInfosLine("i use /setgame a lot"), null);
		assert.equal(parseStreamInfosLine("zzq /setgame A /settitle B"), null);
	});
});

describe("streaminfoschange Speicherplaetze", () => {
	it("save <slot> ohne Infos, mit Infos nur mit Platz in Anfuehrungszeichen (ninou2, 27.10.2026)", async () => {
		const { parseSaveArgs } = await import("../commands/streaminfoschange/index.ts");
		assert.deepEqual(parseSaveArgs(["1"]), { slot: "1", infos: null });
		assert.deepEqual(parseSaveArgs(["\"2\""]), { slot: "2", infos: null });
		const words = "/setgame Darksiders: Warmastered Edition /settitle Darksiders WE, Full Playthrough part 07 \"1\"".split(" ");
		assert.deepEqual(parseSaveArgs(words), { slot: "1", infos: { game: "Darksiders: Warmastered Edition", title: "Darksiders WE, Full Playthrough part 07" } });
		// ohne Anfuehrungszeichen waere "07" kein sicherer Platz
		assert.equal(parseSaveArgs("/setgame A /settitle part 07".split(" ")), null);
		assert.equal(parseSaveArgs([]), null);
	});

	it("Abruf-Zeile wird beim Einfuegen wieder erkannt", async () => {
		const { formatSavedStreamInfos } = await import("../commands/streaminfoschange/index.ts");
		const { parseStreamInfosLine } = await import("../chat-modules/stream-infos-restore/index.ts");
		assert.deepEqual(parseStreamInfosLine(formatSavedStreamInfos("Just Chatting", "zzq")), { game: "Just Chatting", title: "zzq" });
	});
});


describe("botbans <Nummer>", () => {
	it("Ordnungszahlen und Text (ninou2, 28.10.2026)", async () => {
		const { formatNthBotBan, ordinal } = await import("../singletons/moderation.ts");
		assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111, 366].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th", "366th"]);
		const date = new Date("2026-04-24T00:20:51Z");
		assert.equal(formatNthBotBan(5, date, "ninou2", false), "the 5th ban happened on : 2026-04-24 00:20:51 UTC , in @ninou2 channel");
		assert.equal(formatNthBotBan(366, date, "zzq", true), "the 366th Global ban happened on : 2026-04-24 00:20:51 UTC , in @zzq channel");
	});
});
