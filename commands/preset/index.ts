import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import * as phrases from "../../singletons/moderation-phrases.ts";

/**
 * Presets sind wiederverwendbare Phrasensammlungen, die man je Channel aktivieren kann (z. B. "sellerbot"), aus sb-v2.
 * Anlegen, Loeschen und Phrasen aendern darf nur der Owner, ansehen und je Channel schalten alle Mods.
 */
const OWNER_ONLY = new Set(["create", "delete", "addphrase", "addregex", "removephrase", "autoenable"]);

/** "phrase | grund" trennen */
const splitPhraseAndReason = (rest: string, fallbackReason: string) => {
	const index = rest.indexOf("|");
	const phrase = ((index >= 0) ? rest.slice(0, index) : rest).trim();
	const reason = ((index >= 0) ? rest.slice(index + 1) : "").trim() || fallbackReason;
	return { phrase, reason };
};

export default declare({
	Name: "preset",
	Aliases: null,
	Cooldown: 3000,
	Description: "Manage phrase presets and enable them per channel.",
	Usage: "preset <list|phrases|info|status|enable|disable|create|delete|addphrase|addregex|removephrase|autoenable> …",
	// Loeschen nur nach zweiter Bestaetigung (ninou2, 06.10.2026)
	Flags: ["mod", "confirm"],
	Params: [],
	Whitelist_Response: null,
	Code: async function preset (context, sub, ...args) {
		const display = context.displayName;
		const action = sub?.toLowerCase();
		const usage = `${context.usedPrefix}${context.invocation}`;

		if (OWNER_ONLY.has(action)) {
			const permissions = await context.getUserPermissions();
			if (!permissions.administrator) {
				return { reply: null }; // stillschweigend ignorieren, wie in sb-v2
			}
		}

		const presetName = args[0]?.toLowerCase();
		const findChannel = (raw: string | undefined) => {
			const name = (raw ?? context.channel?.Name ?? "").replace(/^#/, "").toLowerCase();
			return { name, channel: sb.Channel.get(name, sb.Platform.get("twitch")) };
		};

		switch (action) {
			case "list": {
				const list = phrases.getPresets();
				if (list.length === 0) {
					return { reply: `@${display}, no presets exist.` };
				}

				return { reply: `@${display}, presets (${list.length}): ${await listOrLink(list.map(i => `${i.Name} (${phrases.getPresetPhrases(i.ID).length})`), "Presets")}` };
			}

			case "phrases": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} phrases <preset>` };
				}

				const target = phrases.getPreset(presetName);
				const list = (target) ? phrases.getPresetPhrases(target.ID) : [];
				if (list.length === 0) {
					return { reply: `@${display}, no phrases in "${presetName}".` };
				}

				const lines = list.map(i => `[${i.ID}] ${(i.Is_Regex) ? "~" : ""}${i.Phrase}`);
				return { reply: `@${display}, ${presetName} has ${list.length} phrases: ${await listOrLink(lines, `Preset ${presetName}`)}` };
			}

			case "info": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} info <preset>` };
				}

				const target = phrases.getPreset(presetName);
				if (!target) {
					return { reply: `@${display}, preset "${presetName}" not found.` };
				}

				const channels = phrases.getPresetChannelIds(target.ID).map(i => sb.Channel.get(i)?.Name).filter(Boolean);
				return {
					reply: `@${display}, preset "${target.Name}" · ${phrases.getPresetPhrases(target.ID).length} phrases · channels: ${(channels.length > 0) ? `${channels.length} — ${await listOrLink(channels as string[], `Channels with preset ${target.Name}`)}` : "none"}${(target.Description) ? ` · ${target.Description}` : ""}`
				};
			}

			case "status": {
				const { name, channel } = findChannel(args[0]);
				const enabled = (channel) ? phrases.getChannelPresets(channel.ID).map(i => i.Name) : [];
				return {
					reply: (enabled.length > 0)
						? `@${display}, active presets in #${name} (${enabled.length}): ${await listOrLink(enabled, `Active presets in #${name}`)}`
						: `@${display}, no presets active in #${name}.`
				};
			}

			case "enable":
			case "disable": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} ${action} <preset> [channel]` };
				}

				const target = phrases.getPreset(presetName);
				if (!target) {
					return { reply: `@${display}, preset "${presetName}" not found.` };
				}

				const { name, channel } = findChannel(args[1]);
				if (!channel) {
					return { reply: `@${display}, I'm not in #${name}.` };
				}

				if (action === "enable") {
					await phrases.enablePreset(target, channel.ID, context.user.Name);
					return { reply: `@${display}, preset "${presetName}" enabled in #${channel.Name}.` };
				}

				const ok = await phrases.disablePreset(target, channel.ID);
				return { reply: (ok) ? `@${display}, preset "${presetName}" disabled in #${channel.Name}.` : `@${display}, preset was not active.` };
			}

			case "create": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} create <name> [description]` };
				}
				else if (phrases.getPreset(presetName)) {
					return { reply: `@${display}, preset "${presetName}" already exists.` };
				}

				await phrases.createPreset(presetName, args.slice(1).join(" ") || null, context.user.Name);
				return { reply: `@${display}, preset "${presetName}" created.` };
			}

			case "delete": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} delete <preset>` };
				}

				const target = phrases.getPreset(presetName);
				if (!target) {
					return { reply: `@${display}, preset not found.` };
				}

				await phrases.deletePreset(target);
				return { reply: `@${display}, preset "${presetName}" deleted.` };
			}

			case "addphrase":
			case "addregex": {
				if (!presetName) {
					return { reply: `@${display}, Usage: ${usage} ${action} <preset> <phrase> [| reason]` };
				}

				const target = phrases.getPreset(presetName);
				if (!target) {
					return { reply: `@${display}, preset "${presetName}" not found.` };
				}

				const { phrase, reason } = splitPhraseAndReason(args.slice(1).join(" "), presetName);
				if (!phrase) {
					return { reply: `@${display}, phrase must not be empty.` };
				}

				if (action === "addregex") {
					try {
						new RegExp(phrase, "i");
					}
					catch (e) {
						return { reply: `@${display}, invalid regex: ${(e as Error).message}` };
					}
				}

				await phrases.addPhrase({ preset: target.ID }, { phrase, reason, isRegex: (action === "addregex"), regexFlags: "i", addedBy: context.user.Name });
				return { reply: `@${display}, ${(action === "addregex") ? "regex" : "phrase"} "${phrase}" added to preset "${presetName}".` };
			}

			case "removephrase": {
				const id = Number(args[1]);
				if (!presetName || !Number.isInteger(id)) {
					return { reply: `@${display}, Usage: ${usage} removephrase <preset> <id>` };
				}

				const target = phrases.getPreset(presetName);
				const found = (target) ? phrases.getPresetPhrases(target.ID).find(i => i.ID === id) : undefined;
				if (!found) {
					return { reply: `@${display}, phrase not found.` };
				}

				await phrases.removePhrase(found);
				return { reply: `@${display}, phrase ${id} removed from "${presetName}".` };
			}

			case "autoenable": {
				const value = args[1]?.toLowerCase();
				if (!presetName || (value !== "on" && value !== "off")) {
					return { reply: `@${display}, Usage: ${usage} autoenable <preset> <on|off>` };
				}

				const target = phrases.getPreset(presetName);
				if (!target) {
					return { reply: `@${display}, preset not found.` };
				}

				await phrases.setPresetAutoEnable(target, value === "on");
				return { reply: `@${display}, auto-enable for "${presetName}" ${(value === "on") ? "enabled" : "disabled"}.` };
			}

			default:
				return { reply: `@${display}, Usage: ${usage} <list|phrases|info|status|enable|disable|…>` };
		}
	},
	Dynamic_Description: null
});
