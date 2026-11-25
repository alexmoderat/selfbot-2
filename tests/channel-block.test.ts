import { test } from "node:test";
import assert from "node:assert/strict";
import { blockChanges, isChannelBlock } from "../utils/channel-block.ts";

const filter = { Type: "Blacklist", Channel: 5, Command: null, User_Alias: null, Invocation: null, Platform: null };
const channel = { ID: 5, platformId: 1 };

test("Channel-Sperre: mit und ohne Platform", () => {
	assert.equal(isChannelBlock(filter, channel), true);
	assert.equal(isChannelBlock({ ...filter, Platform: 1 }, channel), true);
	assert.equal(isChannelBlock({ ...filter, Platform: 2 }, channel), false);
	assert.equal(isChannelBlock({ ...filter, Channel: 6 }, channel), false);
	assert.equal(isChannelBlock({ ...filter, Command: "ping" }, channel), false);
	assert.equal(isChannelBlock({ ...filter, User_Alias: 9 }, channel), false);
});

test("Channel-Sperre: freigeben schaltet alle aktiven ab, sperren braucht nur einen", () => {
	const on = { Active: true };
	const off = { Active: false };
	assert.deepEqual(blockChanges([off, on, on], false), { toggle: [on, on], create: false });
	assert.deepEqual(blockChanges([off, on], true), { toggle: [], create: false });
	assert.deepEqual(blockChanges([off], true), { toggle: [off], create: false });
	assert.deepEqual(blockChanges([], true), { toggle: [], create: true });
	assert.deepEqual(blockChanges([], false), { toggle: [], create: false });
});
