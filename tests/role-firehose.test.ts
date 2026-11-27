import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseSightings, pickFromFirehose, rankUnknown, roleKey } from "../utils/role-firehose.ts";

const line = (channel: string, username: string, badges: string, roomId = "5") => JSON.stringify({
	text: "egal", channel, username, tags: { badges, "room-id": roomId }
});

describe("role-firehose", () => {
	it("liest nur Mod- und VIP-Badges", () => {
		assert.deepEqual(parseSightings(line("a", "u", "lead_moderator/1,subscriber/12,vip/1")), [
			{ channel: "a", channelId: "5", role: "mod", user: "u" },
			{ channel: "a", channelId: "5", role: "vip", user: "u" }
		]);
		assert.deepEqual(parseSightings(line("a", "u", "broadcaster/1,founder/0,constructor/1")), []);
		assert.deepEqual(parseSightings(line("a", "u", "moderator/1", "x"))[0].channelId, null);
	});

	it("verwirft kaputte Nachrichten und ungueltige Logins", () => {
		assert.deepEqual(parseSightings("kein json"), []);
		assert.deepEqual(parseSightings("null"), []);
		assert.deepEqual(parseSightings(line("a') --", "u", "moderator/1")), []);
		assert.deepEqual(parseSightings(JSON.stringify({ channel: "a", tags: { badges: "moderator/1" } })), []);
	});

	it("ordnet nur Channels mit unbekannten Rollen, die meisten zuerst", () => {
		const sightings = [
			...parseSightings(line("alt", "bekannt", "moderator/1")),
			...parseSightings(line("klein", "x", "vip/1")),
			...parseSightings(line("gross", "x", "moderator/1", "7")),
			...parseSightings(line("gross", "y", "vip/1", "7"))
		];
		const known = new Set([roleKey({ channel: "alt", role: "mod", user: "bekannt" })]);
		assert.deepEqual(rankUnknown(sightings, known), [
			{ login: "gross", id: "7", unknown: 2 },
			{ login: "klein", id: "5", unknown: 1 }
		]);
	});

	it("reiht neue ein, zieht alte vor, laesst wartende in Ruhe und haelt das Limit ein", () => {
		const ranked = ["wartet", "alt", "neu", "zuviel"].map(login => ({ login, id: null, unknown: 1 }));
		const queue = new Map([["wartet", "wait" as const], ["alt", "recheck" as const]]);
		assert.deepEqual(pickFromFirehose(ranked, queue, 2), { fresh: [{ login: "neu", id: null }], recheck: ["alt"] });
		assert.deepEqual(pickFromFirehose(ranked, queue, 0), { fresh: [], recheck: [] });
	});
});
