import { declare } from "../../classes/command.ts";
import type { TriggerCommandRow } from "../../singletons/trigger-commands.ts";
import { uuidPrefix } from "../../singletons/moderation-phrases.ts";
import { uploadToHaste } from "../../utils/haste.ts";

/**
 * Trigger-Commands verwalten, aus sb-v2s triggercommands (Ausfuehrung: Chat-Modul trigger-commands).
 * trigger:wort|phrase (ohne Regex, exact:true fuer die ganze Nachricht) oder trigger:/pattern/flags.
 */
const describe = (row: TriggerCommandRow) => JSON.stringify({
	id: row.UUID,
	trigger: row.Pattern,
	response: row.Response,
	cooldown: row.Cooldown,
	mod_only: row.Mod_Only,
	online_only: row.Online_Only,
	offline_only: row.Offline_Only,
	reply: row.Reply,
	whitelist: sb.modules.triggerCommands.parseWhitelist(row.Whitelist),
	global_cooldown: row.Global_Cooldown,
	created_at: new Date(row.Created.valueOf()).toISOString()
}, null, 2);

export default declare({
	Name: "addcmd",
	Aliases: ["rmcmd", "removecmd", "listcmd"],
	Cooldown: 3000,
	Description: "Manage trigger commands: trigger:word/phrase (no regex needed, exact:true for a full-message match) or trigger:/pattern/flags for advanced regex.",
	Usage: "addcmd trigger:word|/pattern/ <reply> [exact:true] [cooldown:5] [modonly:true] [whitelist:id1,id2] [global:true] [reply:true] [channel:name] | rmcmd <id> [channel:name] | listcmd [channel:name]",
	Flags: ["mod"],
	Params: [
		{ name: "trigger", type: "string" },
		{ name: "exact", type: "boolean" },
		{ name: "cooldown", type: "number" },
		{ name: "modonly", type: "boolean" },
		{ name: "online", type: "boolean" },
		{ name: "offline", type: "boolean" },
		{ name: "reply", type: "boolean" },
		{ name: "whitelist", type: "string" },
		{ name: "channel", type: "string" },
		{ name: "global", type: "boolean" }
	],
	Whitelist_Response: null,
	Code: async function addcmd (context, ...args) {
		const display = context.displayName;
		const p = context.params;
		const mode = context.invocation;

		// listcmd: ohne channel: darf auch ein nacktes Wort den Channel angeben
		const channelName = String(p.channel ?? ((mode === "listcmd") ? args[0] : null) ?? context.channel?.Name ?? "").replace(/^#+/, "").toLowerCase();
		const channel = sb.Channel.get(channelName, sb.Platform.getAsserted("twitch"));
		if (!channel) {
			return { reply: `@${display}, I'm not in #${channelName || "?"}.` };
		}

		if (mode === "listcmd") {
			const rows = await sb.modules.triggerCommands.list(channel.ID);
			if (rows.length === 0) {
				return { reply: `@${display}, No trigger commands in #${channel.Name}.` };
			}

			try {
				const url = await uploadToHaste(`Trigger commands for #${channel.Name}:\n\n[\n${rows.map(describe).join(",\n")}\n]`);
				return { reply: `@${display}, ${url}` };
			}
			catch {
				return { reply: `@${display}, upload failed — ${rows.length} command(s) in #${channel.Name}.` };
			}
		}

		if (mode === "rmcmd" || mode === "removecmd") {
			const id = args[0];
			if (!id) {
				return { reply: `@${display}, Usage: ${context.usedPrefix}${mode} <id> [channel:name]` };
			}

			const prefix = uuidPrefix(id);
			const removed = (prefix) ? await sb.modules.triggerCommands.removeByPrefix(channel, prefix) : null;
			if (!removed) {
				return { reply: `@${display}, trigger command "${id}" not found in #${channel.Name}.` };
			}

			return { reply: `@${display}, removed trigger command in #${channel.Name}. (ID: ${removed})` };
		}

		const trigger = sb.modules.triggerCommands.parseTrigger(p.trigger, p.exact === true);
		const response = args.join(" ").trim();
		if (!trigger) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}addcmd trigger:word|/pattern/ <reply> [exact:true] [cooldown:5] [modonly:true] [whitelist:id1,id2] [reply:true] [channel:name]` };
		}
		else if (!response) {
			return { reply: `@${display}, please provide a reply.` };
		}

		try {
			void new RegExp(trigger);
		}
		catch (e) {
			return { reply: `@${display}, invalid regex: ${(e as Error).message}` };
		}

		const whitelist = (p.whitelist) ? p.whitelist.split(",").map(i => i.trim()).filter(Boolean) : [];
		const uuid = await sb.modules.triggerCommands.add(channel, trigger, response, {
			Cooldown: (p.cooldown !== undefined) ? Math.max(0, Math.trunc(p.cooldown) || 5) : 5,
			Mod_Only: p.modonly === true,
			Online_Only: p.online === true,
			Offline_Only: p.offline === true,
			Reply: p.reply === true,
			Whitelist: (whitelist.length > 0) ? JSON.stringify(whitelist) : null,
			Global_Cooldown: p.global === true
		});

		return { reply: `@${display}, ✅ trigger command created in #${channel.Name}. (ID: ${uuid})` };
	},
	Dynamic_Description: null
});
