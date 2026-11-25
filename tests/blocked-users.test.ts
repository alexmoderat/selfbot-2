import { test } from "node:test";
import assert from "node:assert/strict";
import { isGlobalUserBlock, matchesUser } from "../utils/blocked-users.ts";

const filter = { Type: "Blacklist", Active: true, User_Alias: 1, Channel: null, Command: null, Invocation: null, Platform: null };

test("Sperre: nur ein aktiver, globaler Blacklist-Filter auf einen User zaehlt", () => {
	assert.equal(isGlobalUserBlock(filter), true);
	assert.equal(isGlobalUserBlock({ ...filter, Active: false }), false);
	assert.equal(isGlobalUserBlock({ ...filter, User_Alias: null }), false);
	assert.equal(isGlobalUserBlock({ ...filter, Channel: 5 }), false);
	assert.equal(isGlobalUserBlock({ ...filter, Command: "ping" }), false);
	assert.equal(isGlobalUserBlock({ ...filter, Type: "Opt-out" }), false);
});

test("Sperre: trifft per Twitch-ID oder Name", () => {
	const user = { Name: "someone", Twitch_ID: "123" };
	assert.equal(matchesUser(user, { login: "SomeOne" }), true);
	assert.equal(matchesUser(user, { login: "renamed", twitchId: "123" }), true);
	assert.equal(matchesUser(user, { login: "other", twitchId: "456" }), false);
	assert.equal(matchesUser(user, {}), false);
});
