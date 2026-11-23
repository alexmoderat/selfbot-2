import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findByKey, matches, phraseColumns, pickHarshest, severity, uuidPrefix, type ModerationPhrase } from "../singletons/moderation-phrases.ts";
import { channelTopics, parseTopic } from "../singletons/pubsub.ts";
import { parseLength, parseTrigger } from "../commands/banphrases/index.ts";
import { bumpEscalation, formatBotbansText } from "../singletons/moderation.ts";
import { ModerationModule } from "../singletons/moderation-module.ts";
import { rolesFromBadges } from "../utils/text-analysis.ts";

const phrase = (data: Partial<ModerationPhrase>): ModerationPhrase => ({
	ID: 1, UUID: "f97af901-0000-4000-8000-000000000000", Channel: null, Preset: null, Name: null,
	Phrase: "x", Reason: "", Duration: null, Is_Regex: false, Regex_Flags: "i",
	Ignore_VIP: false, Ignore_Sub: false, Escalate: false, Active: true, Online: true, Offline: true,
	Title_Keywords: [], Incremental: false, Multiplier: 1.5, Silent: false, Trigger_Count: 0, Added_By: null, Created: null as never,
	...data
});

describe("matches", () => {
	it("Wortgrenzen auch fuer nicht-lateinische Schrift (Vorfall #ytposidonyt)", () => {
		assert.equal(matches("ты соси", phrase({ Phrase: "соси" })), true);
		assert.equal(matches("сосиска", phrase({ Phrase: "соси" })), false);
	});

	it("woertlich mit Wortgrenze, Sonderzeichen werden nicht als Regex gelesen", () => {
		assert.equal(matches("viewers streamboo .org", phrase({ Phrase: "streamboo" })), true);
		assert.equal(matches("streamboosted", phrase({ Phrase: "streamboo" })), false);
		assert.equal(matches("a.b", phrase({ Phrase: "a.b" })), true);
		assert.equal(matches("axb", phrase({ Phrase: "a.b" })), false);
	});

	it("Regex mit Flags, defekte Regex wirft nicht", () => {
		assert.equal(matches("boostrus.ru", phrase({ Phrase: "boost(rus|central)\\.ru", Is_Regex: true })), true);
		assert.equal(matches("anything", phrase({ Phrase: "(", Is_Regex: true })), false);
	});

	it("g-Flag macht die zwischengespeicherte Regex nicht zustandsbehaftet", () => {
		const p = phrase({ Phrase: "spam", Is_Regex: true, Regex_Flags: "gi" });
		assert.equal(matches("spam", p), true);
		assert.equal(matches("spam", p), true);
		assert.equal(matches("spam", p), true);
	});
});

describe("pickHarshest", () => {
	it("permanent schlaegt Timeout, sonst die laengere Dauer (pajbots greater_than)", () => {
		const short = phrase({ ID: 1, Duration: 60 });
		const long = phrase({ ID: 2, Duration: 600 });
		const perma = phrase({ ID: 3, Duration: null });
		assert.equal(pickHarshest([short, perma, long])?.ID, 3);
		assert.equal(pickHarshest([short, long])?.ID, 2);
		assert.equal(pickHarshest([]), null);
	});

	it("Gleichstand: der erste gewinnt; Eskalation zaehlt mit ihrer Timeout-Stufe", () => {
		assert.equal(pickHarshest([phrase({ ID: 1, Duration: 60 }), phrase({ ID: 2, Duration: 60 })])?.ID, 1);
		assert.equal(severity(phrase({ Escalate: true, Duration: null })), 60);
		assert.equal(pickHarshest([phrase({ ID: 1, Escalate: true }), phrase({ ID: 2, Duration: 300 })])?.ID, 2);
	});
});

describe("phraseColumns", () => {
	it("neue Phrase: Standardwerte, Grund faellt auf den Namen zurueck", () => {
		assert.deepEqual(phraseColumns({ name: "Spam" }, true), {
			Name: "Spam", Reason: "Spam", Duration: null, Is_Regex: false, Regex_Flags: "i",
			Ignore_VIP: false, Ignore_Sub: false, Escalate: false, Active: true, Online: true, Offline: true,
			Title_Keywords: null, Incremental: false, Multiplier: 1.5, Silent: false
		});
	});

	it("neue Felder: nur angegebene aendern eine vorhandene Phrase", () => {
		assert.deepEqual(phraseColumns({ silent: true, multiplier: 2 }, false), { Silent: true, Multiplier: 2 });
		assert.deepEqual(phraseColumns({ titleKeywords: ["a", "b"] }, false), { Title_Keywords: '["a","b"]' });
		assert.deepEqual(phraseColumns({ titleKeywords: [] }, false), { Title_Keywords: "[]" });
	});

	it("vorhandene Phrase: nur angegebene Felder - ohne length: bleibt der Timeout", () => {
		assert.deepEqual(phraseColumns({}, false), {});
		assert.deepEqual(phraseColumns({ escalate: true }, false), { Escalate: true });
		assert.deepEqual(phraseColumns({ duration: null }, false), { Duration: null }, "length:-1 bleibt moeglich");
		assert.deepEqual(phraseColumns({ reason: "seller bot" }, false), { Reason: "seller bot" });
	});
});

describe("uuidPrefix und findByKey", () => {
	it("erkennt UUID-Anfaenge ab 8 Zeichen, sonst null", () => {
		assert.equal(uuidPrefix("F97AF901"), "f97af901");
		assert.equal(uuidPrefix("f97af901-00"), "f97af901-00");
		assert.equal(uuidPrefix("f97af90"), null);
		assert.equal(uuidPrefix("spammer1"), null);
		assert.equal(uuidPrefix("f97af901-"), null);
	});

	it("sucht in der Reihenfolge UUID, Name, Wortlaut", () => {
		const list = [
			phrase({ ID: 1, UUID: "aaaaaaaa-1", Name: "Viewbot", Phrase: "foo" }),
			phrase({ ID: 2, UUID: "bbbbbbbb-2", Name: null, Phrase: "viewbot" })
		];
		assert.deepEqual(findByKey(list, "aaaaaaaa").map(i => i.ID), [1]);
		assert.deepEqual(findByKey(list, "viewbot").map(i => i.ID), [1], "Name vor Wortlaut");
		assert.deepEqual(findByKey(list, "nope"), []);
	});

	it("Grund als letzte Stufe, mehrdeutig liefert alle Treffer", () => {
		const list = [
			phrase({ ID: 1, Phrase: "a", Reason: "seller bot" }),
			phrase({ ID: 2, Phrase: "b", Reason: "seller bot" }),
			phrase({ ID: 3, Phrase: "c", Reason: "Racism" })
		];
		assert.deepEqual(findByKey(list, "racism").map(i => i.ID), [3]);
		assert.deepEqual(findByKey(list, "seller bot").map(i => i.ID), [1, 2]);
		assert.deepEqual(findByKey([phrase({ ID: 4, Phrase: "x", Reason: "" })], ""), []);
	});
});

describe("banphrases-Argumente", () => {
	it("trigger: als Wort oder /regex/flags", () => {
		assert.deepEqual(parseTrigger("hello"), { phrase: "hello", isRegex: false, regexFlags: "i" });
		assert.deepEqual(parseTrigger("/a|b/gi"), { phrase: "a|b", isRegex: true, regexFlags: "gi" });
		assert.equal(parseTrigger(undefined), null);
	});

	it("length: -1 = permanent, sonst 1 s bis 14 Tage", () => {
		assert.equal(parseLength(-1), null);
		assert.equal(parseLength(undefined), null);
		assert.equal(parseLength(0), 1);
		assert.equal(parseLength(600), 600);
		assert.equal(parseLength(99_999_999), 1_209_600);
	});
});


describe("Hermes-Themen", () => {
	it("Topic-Satz pro Channel und Zerlegung", () => {
		const topics = channelTopics("1", "2");
		assert.equal(topics.length, 11);
		assert.ok(topics.includes("chat_moderator_actions.1.2"));
		assert.deepEqual(parseTopic("chat_moderator_actions.1.2"), { prefix: "chat_moderator_actions", broadcasterId: "2" });
		assert.deepEqual(parseTopic("raid.2"), { prefix: "raid", broadcasterId: "2" });
	});
});

describe("Eskalation", () => {
	it("zaehlt hoch und verfaellt nach 24 h", () => {
		const key = `test-${Math.random()}`;
		assert.equal(bumpEscalation(key, 1000), 1);
		assert.equal(bumpEscalation(key, 2000), 2);
		assert.equal(bumpEscalation(key, 3000), 3);
		assert.equal(bumpEscalation(key, 3000 + 24 * 60 * 60 * 1000 + 1), 1);
	});
});

describe("Auto-Ban-Text und Rollen", () => {
	it("Vorlage mit Platzhaltern, Standard ohne eigene Vorlage", () => {
		const data = { username: "alexmoderat", channel: "test", count: 3, global: 10 };
		assert.equal(formatBotbansText(null, data), "@alexmoderat Auto-Bans in #test: 3 · Global: 10.");
		assert.equal(formatBotbansText("{count}/{global} in {channel}", data), "3/10 in test");
	});

	it("Rollen aus Badges, Founder zaehlt als Sub", () => {
		const roles = rolesFromBadges("x", [{ set_id: "vip" }, { set_id: "founder" }]);
		assert.equal(roles.isVip, true);
		assert.equal(roles.isSubscriber, true);
		assert.equal(roles.isMod, false);
	});
});

describe("sb.modules.moderation", () => {
	it("JSON wie bei den anderen Bots: nur Zaehler und config", () => {
		const json = JSON.parse(JSON.stringify(new ModerationModule())) as Record<string, unknown>;
		assert.deepEqual(Object.keys(json), ["banphrasesTriggered", "config"]);
		assert.equal(typeof json.banphrasesTriggered, "number");
		assert.deepEqual(json.config, { repeatedOffensesThreshold: 7200, maxTimeoutDuration: 1_209_600, recentMessageTTL: 600 });
	});

	it("stats(): aktive Eskalationen verfallen nach 24 h", () => {
		const now = 5_000_000_000_000;
		bumpEscalation("stats-test", now);
		const module = new ModerationModule();
		assert.ok(module.stats(now).activeEscalations >= 1);
		assert.equal(module.stats(now + 25 * 60 * 60 * 1000).activeEscalations, 0);
		assert.equal("reloadInterval" in module.stats(now), false, "nur unter config");
	});
});

describe("Moderation: Stream-Zustand und Wiederholungstaeter", () => {
	const base = { Active: true, Online: true, Offline: true, Title_Keywords: [] as string[] };

	it("inaktive Phrasen und Online/Offline-Schalter", async () => {
		const { appliesToState } = await import("../singletons/moderation-phrases.ts");
		assert.equal(appliesToState({ ...base, Active: false }, null), false);
		assert.equal(appliesToState(base, null), true);
		assert.equal(appliesToState({ ...base, Online: false }, { online: true, title: null }), false);
		assert.equal(appliesToState({ ...base, Online: false }, { online: false, title: null }), true);
		assert.equal(appliesToState({ ...base, Offline: false }, { online: false, title: null }), false);
	});

	it("Titel-Stichworte gelten nur live", async () => {
		const { appliesToState } = await import("../singletons/moderation-phrases.ts");
		const phrase = { ...base, Title_Keywords: ["giveaway", "Raffle"] };
		assert.equal(appliesToState(phrase, { online: true, title: "Big GIVEAWAY today" }), true);
		assert.equal(appliesToState(phrase, { online: true, title: "just chatting" }), false);
		assert.equal(appliesToState(phrase, { online: true, title: null }), false);
		assert.equal(appliesToState(phrase, { online: false, title: null }), true);
	});

	it("Dauer waechst mit dem Multiplier und ist gedeckelt", async () => {
		const { incrementalDuration } = await import("../singletons/moderation-phrases.ts");
		assert.equal(incrementalDuration(600, 1.5, 1, 1_209_600), 600);
		assert.equal(incrementalDuration(600, 1.5, 2, 1_209_600), 900);
		assert.equal(incrementalDuration(600, 1.5, 3, 1_209_600), 1350);
		assert.equal(incrementalDuration(600, 2, 40, 1_209_600), 1_209_600);
		assert.equal(incrementalDuration(null, 1.5, 5, 1_209_600), null);
		assert.equal(incrementalDuration(600, 0.5, 3, 1_209_600), 600); // Multiplier unter 1 verkuerzt nie
	});

	it("Treffer zaehlen innerhalb der Frist, danach von vorn", async () => {
		const { bumpOffense } = await import("../singletons/moderation.ts");
		const window = 7_200_000;
		assert.equal(bumpOffense("t:1", window, 1000), 1);
		assert.equal(bumpOffense("t:1", window, 2000), 2);
		assert.equal(bumpOffense("t:1", window, 2000 + window + 1), 1);
	});

	it("Title_Keywords aus der DB", async () => {
		const { parseKeywords } = await import("../singletons/moderation-phrases.ts");
		assert.deepEqual(parseKeywords('["a","b"]'), ["a", "b"]);
		assert.deepEqual(parseKeywords(null), []);
		assert.deepEqual(parseKeywords("kaputt"), []);
		assert.deepEqual(parseKeywords('{"a":1}'), []);
	});
});
