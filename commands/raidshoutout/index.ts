import { declare } from "../../classes/command.ts";

/** Automatischen Raid-Shoutout (Modul raid-shoutout) je Channel an/aus, aus sb-v2 */
export default declare({
	Name: "raidshoutout",
	Aliases: [],
	Cooldown: 3000,
	Description: "Turns the automatic raid shoutout on or off for this channel.",
	Usage: "raidshoutout <on|off>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function raidShoutout (context, state) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const value = state?.toLowerCase();
		if (value !== "on" && value !== "off") {
			// sb-v2 antwortete hier "an"/"aus" - Chat-Antworten sind englisch
			const current = (await channel.getDataProperty("raidShoutout")) === true;
			return { reply: `@${display}, Raid shoutout in #${channel.Name}: ${(current) ? "on" : "off"}. Usage: raidshoutout <on|off>` };
		}

		await channel.setDataProperty("raidShoutout", value === "on");
		return { reply: `@${display}, Raid shoutout in #${channel.Name} ${(value === "on") ? "enabled" : "disabled"}.` };
	},
	Dynamic_Description: null
});
