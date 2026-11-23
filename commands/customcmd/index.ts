import { declare } from "../../classes/command.ts";
import type { CustomCommandOptions, CustomCommandRow } from "../../singletons/custom-commands.ts";
import { uuidPrefix } from "../../singletons/moderation-phrases.ts";

/**
 * Custom Commands verwalten, aus sb-v2 (Ausfuehrung: singletons/custom-commands.ts). Aenderungen wirken sofort.
 */
const describe = (row: CustomCommandRow) => {
	const flags = [];
	if (row.Mod_Only) {
		flags.push("mod-only");
	}
	if (row.Reply) {
		flags.push("reply");
	}
	if (row.Online_Only) {
		flags.push("online-only");
	}
	if (row.Offline_Only) {
		flags.push("offline-only");
	}
	if (row.Cooldown !== 5) {
		flags.push(`cd:${row.Cooldown}s`);
	}

	return `${row.Name}${(flags.length > 0) ? ` [${flags.join(", ")}]` : ""}`;
};

export default declare({
	Name: "customcmd",
	Aliases: ["customcmds", "cc"],
	Cooldown: 3000,
	Description: "Create, edit, delete and list your own per-channel chat commands.",
	Usage: "customcmd <add|edit|remove|list|modonly> !name [reply] [cooldown:5] [reply:true] [modonly:true] [online:true] [offline:true]",
	// Loeschen nur nach zweiter Bestaetigung (ninou2, 06.10.2026)
	Flags: ["mod", "confirm"],
	Params: [
		{ name: "cooldown", type: "number" },
		{ name: "reply", type: "boolean" },
		{ name: "modonly", type: "boolean" },
		{ name: "online", type: "boolean" },
		{ name: "offline", type: "boolean" }
	],
	Whitelist_Response: null,
	Code: async function customcmd (context, sub, nameRaw, ...responseWords) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const action = sub?.toLowerCase();
		const name = nameRaw?.toLowerCase();
		const p = context.params;
		const options: CustomCommandOptions = {
			...((p.cooldown !== undefined) ? { Cooldown: Math.max(0, Math.trunc(p.cooldown) || 5) } : {}),
			...((p.reply !== undefined) ? { Reply: p.reply } : {}),
			...((p.modonly !== undefined) ? { Mod_Only: p.modonly } : {}),
			...((p.online !== undefined) ? { Online_Only: p.online } : {}),
			...((p.offline !== undefined) ? { Offline_Only: p.offline } : {})
		};

		if (action === "list") {
			const list = await sb.modules.customCommands.list(channel);
			if (list.length === 0) {
				return { reply: `@${display}, no custom commands in #${channel.Name}.` };
			}

			return { reply: `@${display}, ${list.length} command(s) in #${channel.Name}: ${list.map(describe).join(" · ")}` };
		}
		else if (!["add", "edit", "remove", "delete", "modonly"].includes(action ?? "")) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <add|edit|remove|list|modonly> !name [reply] [flags]` };
		}
		else if (!name) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${action} !name …` };
		}

		if (action === "add") {
			if (!name.startsWith("!")) {
				return { reply: `@${display}, command name must start with "!" (e.g. !discord).` };
			}

			const response = responseWords.join(" ").trim();
			if (!response) {
				return { reply: `@${display}, please provide a response.` };
			}
			else if (await sb.modules.customCommands.get(channel, name)) {
				return { reply: `@${display}, command ${name} already exists. Use "edit" to change it.` };
			}

			const uuid = await sb.modules.customCommands.add(channel, name, response, options);
			return { reply: `@${display}, ✅ command ${name} added. (ID: ${uuid})` };
		}

		if (action === "edit") {
			const existing = await sb.modules.customCommands.get(channel, name);
			if (!existing) {
				return { reply: `@${display}, command ${name} not found.` };
			}

			await sb.modules.customCommands.edit(existing, responseWords.join(" ").trim() || existing.Response, options);
			return { reply: `@${display}, ✅ command ${name} updated.` };
		}

		if (action === "modonly") {
			const existing = await sb.modules.customCommands.get(channel, name);
			if (!existing) {
				return { reply: `@${display}, command ${name} not found.` };
			}

			await sb.modules.customCommands.edit(existing, existing.Response, { Mod_Only: !existing.Mod_Only });
			return { reply: `@${display}, ✅ ${name} is now ${(existing.Mod_Only) ? "for everyone" : "mod-only"}.` };
		}

		// Loeschen per Name oder Kurz-ID
		const prefix = (name.startsWith("!")) ? null : uuidPrefix(name);
		const list = await sb.modules.customCommands.list(channel);
		const byId = (prefix) ? list.filter(i => i.UUID.startsWith(prefix)) : [];
		const existing = (byId.length === 1) ? byId[0] : await sb.modules.customCommands.get(channel, name);
		if (!existing) {
			return { reply: `@${display}, command "${name}" not found.` };
		}

		await sb.modules.customCommands.remove(existing);
		return { reply: `@${display}, ✅ command ${existing.Name} deleted. (ID: ${existing.UUID})` };
	},
	Dynamic_Description: null
});
