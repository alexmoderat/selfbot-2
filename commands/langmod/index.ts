import { declare } from "../../classes/command.ts";

/** An/Aus der Uebersetzungs-Moderation (Modul language-moderation) pro Channel, Default aus - aus sb-v2 */
export default declare({
	Name: "langmod",
	Aliases: [],
	Cooldown: 3000,
	Description: "Turns automatic translation-based moderation on or off for this channel.",
	Usage: "langmod <on|off>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function langmod (context, state) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const value = state?.toLowerCase();
		if (value !== "on" && value !== "off") {
			const current = await channel.getDataProperty("languageModeration");
			// sb-v2 antwortete hier noch mit "an/aus" - Antworten sind Englisch
			return { reply: `@${display}, language moderation in #${channel.Name}: ${(current) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off>` };
		}

		await channel.setDataProperty("languageModeration", value === "on");
		return { reply: `@${display}, language moderation in #${channel.Name} ${(value === "on") ? "enabled" : "disabled"}.` };
	},
	Dynamic_Description: null
});
