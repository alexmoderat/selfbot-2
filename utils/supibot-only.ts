import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseLegacyCommandSource, type ListedCommand } from "./command-listing.ts";

/**
 * Supibot-Commands, die dieser Bot (noch) nicht hat - fuer den Link "Commands only working with Supibot" im Dashboard
 * (ninou2, 07.11.2026: "add ( commands only working with supibot ) and make it clickable that show this page").
 * Statisch aus dem Supibot-Checkout gelesen, wie die utility-bot-Commands in command-listing.ts.
 */
export const SUPIBOT_COMMANDS_DIR = "/root/supibot/commands";

export const loadSupibotCommands = (dir = SUPIBOT_COMMANDS_DIR): ListedCommand[] => {
	if (!existsSync(dir)) {
		return [];
	}

	const list: ListedCommand[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const file = join(dir, entry.name, "index.ts");
		if (!entry.isDirectory() || !existsSync(file)) {
			continue;
		}

		const parsed = parseLegacyCommandSource(readFileSync(file, "utf8"));
		if (parsed) {
			list.push(parsed);
		}
	}

	return list;
};

/** Supibot-Commands, deren Name weder Name noch Alias eines eigenen Commands ist, alphabetisch */
export const supibotOnly = (supibot: readonly ListedCommand[], own: readonly Pick<ListedCommand, "Name" | "Aliases">[]) => {
	const known = new Set(own.flatMap(i => [i.Name, ...i.Aliases].map(j => j.toLowerCase())));
	return supibot.filter(i => !known.has(i.Name)).sort((a, b) => a.Name.localeCompare(b.Name));
};

/** Zeilenformat fuer cmdlist.js (#cmds) auf dem eigenen Haste-Server: "$ name ($a, $b) — Beschreibung" */
export const formatSupibotOnly = (list: readonly ListedCommand[]) => list.map(i => {
	const aliases = (i.Aliases.length > 0) ? ` (${i.Aliases.map(j => `$${j}`).join(", ")})` : "";
	return `$ ${i.Name}${aliases} — ${i.Description ?? "no description"}`;
}).join("\n");
