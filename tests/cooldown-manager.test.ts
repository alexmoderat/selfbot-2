import { describe, it } from "node:test";
import assert from "node:assert/strict";
import CooldownManager from "../utils/cooldown-manager.ts";

describe("CooldownManager", () => {
	it("blockiert innerhalb des Cooldowns und gibt danach frei", () => {
		const manager = new CooldownManager();
		manager.set(1, 5, "ping", 3000, 1000);
		assert.equal(manager.check(1, 5, "ping", false, 2000), false);
		assert.equal(manager.check(1, 5, "ping", false, 4000), true);
	});

	it("trennt Channel, User und Command", () => {
		const manager = new CooldownManager();
		manager.set(1, 5, "ping", 3000, 1000);
		assert.equal(manager.check(2, 5, "ping", false, 2000), true);
		assert.equal(manager.check(1, 6, "ping", false, 2000), true);
		assert.equal(manager.check(1, 5, "roll", false, 2000), true);
	});

	it("behandelt PMs (Symbol) als eigenen Channel", () => {
		const manager = new CooldownManager();
		const pm = Symbol("pm");
		manager.set(pm, 5, "ping", 3000, 1000);
		assert.equal(manager.check(pm, 5, "ping", false, 2000), false);
		assert.equal(manager.check(1, 5, "ping", false, 2000), true);
	});

	it("pending sperrt alle Commands des Users, bis es aufgehoben wird oder ablaeuft", () => {
		const manager = new CooldownManager(10_000);
		manager.setPending(5, "busy", 1000);
		assert.equal(manager.check(1, 5, "roll", false, 2000), false);
		assert.equal(manager.check(1, 5, "roll", true, 2000), true, "skipPending ignoriert die Sperre");
		assert.equal(manager.check(1, 5, "roll", false, 12_000), true, "laeuft nach dem Timeout ab");

		manager.setPending(5, "busy", 20_000);
		manager.unsetPending(5);
		assert.equal(manager.check(1, 5, "roll", false, 20_001), true);
	});

	it("ignoriert Cooldowns <= 0", () => {
		const manager = new CooldownManager();
		manager.set(1, 5, "ping", 0, 1000);
		assert.equal(manager.check(1, 5, "ping", false, 1000), true);
	});
});
