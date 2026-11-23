import { declare } from "../../classes/command.ts";
import { formatUsage, type ListedCommand } from "../../utils/command-listing.ts";
import { buildCommandsUrl } from "../botcommands/index.ts";

// Command-Liste und Einzelhilfe wie sb-v2s commands (alexmoderat, 24.10.2026: "Wie die alte sb-v2-Seite") - statt
// Supibots help (Antwort "Commands available here", Einzelhilfe im Supibot-Format, helpgrep). Die Liste ist dieselbe
// wie bei botcommands: seit 01.11.2026 die Seite /commands, vorher paste.alexmoderat.eu (nie eine eigene clipzy-Seite)
let cachedList: { names: string; url: string; } | null = null;
/** Dieselbe Seite wie botcommands und die Bot-Werbung (alexmoderat: "sb-v2 hatte nicht clipzy") */
const getListUrl = async () => {
	const names = [...sb.Command.data.keys()].sort().join(",");
	if (cachedList?.names !== names) {
		const url = await buildCommandsUrl();
		if (!url) {
			throw new Error("command list link not available");
		}
		cachedList = { names, url };
	}

	return cachedList.url;
};

/** Einzelhilfe wie sb-v2: "name (aliases) · Beschreibung · Permission: mod · Cooldown: 3s · Usage: sb ..." */
export const formatCommandHelp = (command: ListedCommand & { Cooldown: number; }, prefix: string) => {
	const parts = [`${command.Name}${(command.Aliases.length > 0) ? ` (${command.Aliases.join(", ")})` : ""}`];
	if (command.Description) {
		parts.push(command.Description);
	}
	parts.push(`Permission: ${command.permission}`, `Cooldown: ${command.Cooldown / 1000}s`);
	const usage = formatUsage(command, prefix);
	if (usage) {
		parts.push(`Usage: ${usage}`);
	}
	return parts.join(" · ");
};

export default declare({
	Name: "help",
	Aliases: ["commands", "cmds"],
	Cooldown: 3000,
	Description: "Lists all loaded commands; with an argument, help for a single one.",
	Usage: "help [command]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function help (context, target) {
		const display = context.displayName;

		if (target) {
			const name = target.toLowerCase().replace(/^[!#]+/, "");
			const command = sb.Command.get(name);
			if (!command) {
				return { reply: `@${display}, no command "${name}".` };
			}
			return { reply: `@${display}, ${formatCommandHelp({ ...command.toListed(), Cooldown: command.Cooldown }, sb.Command.prefix)}` };
		}

		try {
			return { reply: `@${display}, ${sb.Command.data.size} commands: ${await getListUrl()}` };
		}
		catch (e) {
			return { reply: `@${display}, upload failed (${(e instanceof Error) ? e.message : String(e)}) — ${sb.Command.data.size} commands loaded.` };
		}
	},
	Dynamic_Description: null
});
