import { test } from "node:test";
import assert from "node:assert/strict";
import { banBlockDecision, banBlockReason } from "../utils/ban-block.ts";

const ban = { action: "ban", targetUser: "someone", modName: "alexmoderat", reason: "spam", channelName: "alexmoderat", botTriggered: false };
const decide = (change: Partial<typeof ban>) => banBlockDecision({ ...ban, ...change }, "alexmoderat");

test("ban-block: eigener Ban im eigenen Channel sperrt", () => {
	assert.equal(decide({}), "block");
	assert.equal(decide({ reason: "" }), "block");
});

test("ban-block: Auto-Bans, Timeouts, andere Mods und andere Channels sperren nicht", () => {
	assert.equal(decide({ botTriggered: true }), null);
	assert.equal(decide({ reason: "Automated Ban by alexmoderat - Account younger than 7 days" }), null);
	assert.equal(decide({ reason: "Triggered banphrase: x (Automated by alexmoderat)" }), null);
	assert.equal(decide({ action: "timeout" }), null);
	assert.equal(decide({ modName: "itsbr0dyy" }), null);
	assert.equal(decide({ channelName: "xyqra" }), null);
	assert.equal(decide({ targetUser: "alexmoderat" }), null);
});

test("ban-block: Entbannen im eigenen Channel hebt auf, Grund hat einen Ersatztext", () => {
	assert.equal(decide({ action: "unban", modName: "itsbr0dyy" }), "unblock");
	assert.equal(decide({ action: "unban", channelName: "xyqra" }), null);
	assert.equal(banBlockReason(" "), "You are blocked from this bot: banned in the bot owner's chat");
});
