import { test } from "node:test";
import assert from "node:assert/strict";
import { canJoinOrPart } from "../utils/join-access.ts";

test("join/part: Administratoren duerfen jeden Channel", () => {
	assert.equal(canJoinOrPart("alexmoderat", "dburgers2", true), true);
});

test("join/part: andere nur den eigenen Channel", () => {
	assert.equal(canJoinOrPart("lh0k", "lh0k", false), true);
	assert.equal(canJoinOrPart("LH0K", "lh0k", false), true);
	assert.equal(canJoinOrPart("lh0k", "dburgers2", false), false);
});
