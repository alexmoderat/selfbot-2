import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLevel, effectiveLevel, isLevelAllowed, parseLevel } from "../utils/command-levels.ts";

const perms = (p: Partial<{ administrator: boolean; channelOwner: boolean; moderator: boolean; }>) => ({ administrator: false, channelOwner: false, moderator: false, ...p });

test("command-levels: Channel kann nur strenger stellen (ninou2, 29.10.2026)", () => {
	assert.equal(effectiveLevel("everyone", "streamer"), "streamer");
	assert.equal(effectiveLevel("mod", "mod"), "mod");
	assert.equal(effectiveLevel("mod", null), "mod");
	assert.equal(applyLevel({}, "pyramid", "mod", "everyone"), null);
	assert.deepEqual(applyLevel({}, "pyramid", "mod", "streamer"), { pyramid: "streamer" });
	assert.deepEqual(applyLevel({ pyramid: "streamer" }, "pyramid", "mod", "mod"), {});
	assert.deepEqual(applyLevel({ tf: "mod" }, "tf", "everyone", "everyone"), {});
});

test("command-levels: wer darf", () => {
	assert.equal(isLevelAllowed(perms({}), "everyone"), true);
	assert.equal(isLevelAllowed(perms({ moderator: true }), "mod"), true);
	assert.equal(isLevelAllowed(perms({ moderator: true }), "streamer"), false);
	assert.equal(isLevelAllowed(perms({ channelOwner: true }), "streamer"), true);
	assert.equal(isLevelAllowed(perms({ administrator: true }), "streamer"), true);
});

test("command-levels: Eingaben", () => {
	assert.equal(parseLevel("anyone"), "everyone");
	assert.equal(parseLevel("Mods"), "mod");
	assert.equal(parseLevel("streamer"), "streamer");
	assert.equal(parseLevel("zzq"), null);
});
