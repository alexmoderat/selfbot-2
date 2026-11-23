import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { commandDefinitions } from "../commands/index.ts";
import { chatModuleDefinitions } from "../chat-modules/index.ts";
import { toRawUrl } from "../commands/massban/index.ts";

describe("Registrierung", () => {
	it("Command-Namen und Aliase sind eindeutig", () => {
		const seen = new Map<string, string>();
		for (const command of commandDefinitions) {
			for (const name of [command.Name, ...(command.Aliases ?? [])]) {
				const key = name.toLowerCase();
				assert.equal(seen.has(key), false, `"${name}" doppelt (${command.Name} und ${seen.get(key)})`);
				seen.set(key, command.Name);
			}
		}
	});

	it("Commands sind alphabetisch eingetragen (AGENTS.md)", () => {
		const names = commandDefinitions.map(i => i.Name);
		assert.deepEqual(names, [...names].sort((a, b) => (a < b) ? -1 : (a > b) ? 1 : 0));
	});

	it("Chat-Modul-Namen sind eindeutig und beschrieben", () => {
		const names = chatModuleDefinitions.map(i => i.name);
		assert.equal(new Set(names).size, names.length);
		for (const module of chatModuleDefinitions) {
			assert.ok((module.description ?? "").length > 0, module.name);
		}
	});
});

describe("massban toRawUrl", () => {
	it("biegt Haste-Links auf die Rohfassung um", () => {
		assert.equal(toRawUrl("https://haste.zneix.eu/abc"), "https://haste.zneix.eu/raw/abc");
		assert.equal(toRawUrl("https://clipzy.org/haste/abc"), "https://clipzy.org/haste/raw/abc");
		assert.equal(toRawUrl("https://pastebin.com/abc"), "https://pastebin.com/abc");
	});
});
