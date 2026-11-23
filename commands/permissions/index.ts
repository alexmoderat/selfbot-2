import { declare } from "../../classes/command.ts";
import { uploadList } from "../../utils/haste.ts";
import { applyLevel, describeLevel, effectiveLevel, parseLevel, type CommandLevel } from "../../utils/command-levels.ts";

/**
 * Rechte-Stufe je Command im eigenen Channel (ninou2, 29.10.2026: "so for all the commands you dont have the permissions
 * levels yet"): "perm <command> everyone|mods|streamer". Nur strenger als der Command ohnehin ist; aendern darf nur
 * der Streamer (und Bot-Admins), ansehen jeder. Dieselbe Einstellung wie im Dashboard unter Bot Commands.
 */
const MAX_INLINE = 350;

export default declare({
	Name: "permissions",
	Aliases: ["perm", "perms"],
	Cooldown: 3000,
	Description: "Shows or sets who can use a command in this channel: everyone, mods or streamer only (only stricter than the command itself).",
	Usage: "perm | perm <command> | perm <command> everyone|mods|streamer",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function permissions (context, commandName, levelInput) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}

		const prefix = context.usedPrefix;
		const overrides = (await channel.getDataProperty("commandLevels")) ?? {};
		if (!commandName) {
			const entries = Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b));
			if (entries.length === 0) {
				return { reply: `@${display}, no command has a stricter level in this channel. Usage: ${prefix}perm <command> everyone|mods|streamer` };
			}

			const group = (level: string) => entries.filter(([, l]) => l === level).map(([name]) => name);
			const parts = [["mods", group("mod")], ["streamer only", group("streamer")]]
				.filter(([, names]) => names.length > 0)
				.map(([label, names]) => `${label as string}: ${(names as string[]).join(", ")}`);
			const text = parts.join(" · ");
			if (text.length <= MAX_INLINE) {
				return { reply: `@${display}, stricter levels in this channel - ${text}` };
			}

			const link = await uploadList(`Command levels in #${channel.Name}`, entries.map(([name, level]) => `${name}: ${describeLevel(level)}`));
			return { reply: `@${display}, ${entries.length} commands have a stricter level in this channel: ${link}` };
		}

		const command = sb.Command.get(commandName.replace(/^!/, "").toLowerCase());
		if (!command) {
			return { success: false, reply: `@${display}, there's no command called ${commandName}.` };
		}
		else if (command.Flags.includes("owner")) {
			return { success: false, reply: `@${display}, ${command.Name} is a bot-owner command, its level can't be changed.` };
		}

		const own: CommandLevel = (command.Flags.includes("mod")) ? "mod" : "everyone";
		if (!levelInput) {
			return { reply: `@${display}, ${command.Name} can be used by: ${describeLevel(effectiveLevel(own, overrides[command.Name]))}.` };
		}

		const level = parseLevel(levelInput);
		if (!level) {
			return { success: false, reply: `@${display}, Usage: ${prefix}perm <command> everyone|mods|streamer` };
		}

		const userPermissions = await context.getUserPermissions();
		if (!userPermissions.channelOwner && !userPermissions.administrator) {
			return { success: false, reply: `@${display}, only the streamer can change command levels.` };
		}

		const updated = applyLevel(overrides, command.Name, own, level);
		if (!updated) {
			return { success: false, reply: `@${display}, ${command.Name} is mod-only by itself, it can't be opened to everyone.` };
		}

		await channel.setDataProperty("commandLevels", updated);
		return { reply: `@${display}, ${command.Name} can now be used by: ${describeLevel(effectiveLevel(own, updated[command.Name]))}.` };
	},
	Dynamic_Description: null
});
