import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Command } from "../classes/command.ts";
import { commandDefinitions } from "../commands/index.ts";
import { checkRunLimits, PUBLIC_RUN_COMMANDS, resetRunLimits, runPublicCommand } from "../web/command-runner.ts";

Command.importData(commandDefinitions);

let days: string[] = [];
let lookedUp: string[] = [];
// Im Neubau laufen die Commands ueber sb.modules.streamTracking.streamData
const streamData = {};
(globalThis as unknown as { sb: unknown; }).sb = { modules: { streamTracking: { streamData } } };
Object.assign(streamData, {
	fetchUserId: async (name: string) => { lookedUp.push(name); return "1"; },
	getDays: async () => days,
	getMonthlyBreakdown: async () => []
});

beforeEach(() => { resetRunLimits(); days = ["2024-05-01", "2024-05-02"]; lookedUp = []; });

const run = (input: unknown, channel: unknown = "ninou2", ip = "1.1.1.1", now = 1_000_000) => runPublicCommand({ channel, input, ip, now });

test("Freigabeliste: jeder Befehl existiert und ist ohne Rechte nutzbar", () => {
	for (const name of PUBLIC_RUN_COMMANDS) {
		const command = Command.get(name);
		assert.ok(command, `${name} fehlt`);
		assert.equal(command.permission, "everyone", name);
	}
});

test('Website: Befehl laeuft wie im Channel, Antwort ohne "@web," (ninou2, 03.11.2026: "as if someone was trying to tigger the [command] from a chat")', async () => {
	assert.deepEqual(await run("ds total"), { status: 200, replies: ["ninou2 has streamed on [2] days all-time."] });
	assert.deepEqual(lookedUp, ["ninou2"]);
});

test("Website: Prefix, Alias, Grossschreibung und anderer Channel im Argument", async () => {
	resetRunLimits();
	assert.equal((await run("!DS xqc total")).status, 200);
	resetRunLimits();
	assert.equal((await run("sb daysstreamed total")).status, 200);
	assert.deepEqual(lookedUp, ["xqc", "ninou2"]);
});

test("Website: nicht freigegebene und unbekannte Befehle werden abgelehnt, nichts wird ausgefuehrt", async () => {
	for (const input of ["massban zzq", "restart", "timer add zzq", "join zzq", "zzqzzq"]) {
		const result = await run(input);
		assert.equal(result.status, 403, input);
		assert.ok("error" in result && result.error.includes("can't be used on the website"));
	}
	assert.deepEqual(lookedUp, []);
});

test("Website: ungueltige Eingaben", async () => {
	assert.equal((await run("ds", "")).status, 400);
	assert.equal((await run("ds", "bad name!")).status, 400);
	assert.equal((await run("")).status, 400);
	assert.equal((await run("x".repeat(201))).status, 400);
	assert.equal((await run("ds", "@NINOU2")).status, 200);
});

test("Website: Abklingzeit wie im Chat und Limit pro IP", async () => {
	assert.equal((await run("ds total", "ninou2", "1.1.1.1", 1_000_000)).status, 200);
	const blocked = await run("ds total", "ninou2", "1.1.1.1", 1_001_000);
	assert.equal(blocked.status, 429);
	assert.ok("retryAfter" in blocked && blocked.retryAfter === 2);
	assert.equal((await run("ds total", "ninou2", "2.2.2.2", 1_001_000)).status, 200, "andere IP ist nicht betroffen");
	assert.equal((await run("ds total", "ninou2", "1.1.1.1", 1_003_000)).status, 200);
});

test("Website: hoechstens 30 Aufrufe pro Minute und IP, auch ueber verschiedene Befehle", () => {
	const command = { Name: "zzq", Cooldown: 0 };
	for (let i = 0; i < 30; i++) {
		assert.equal(checkRunLimits("3.3.3.3", command, 1000 + i), 0);
	}
	assert.equal(checkRunLimits("3.3.3.3", command, 2000), 59);
	assert.equal(checkRunLimits("4.4.4.4", command, 2000), 0);
	assert.equal(checkRunLimits("3.3.3.3", command, 61_001), 0);
});
