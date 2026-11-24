import { declare } from "../../classes/command.ts";

/**
 * Meldungen zu neuen globalen Twitch-Badges und -Emotes pro Channel ein- und ausschalten (ninou2, 13.11.2026: "command disabled by
 * default, the user enable from the website, add a custom message part"). Im Live-Bot ging das ueber das Dashboard; das gibt es im
 * Neubau nicht mehr, deshalb als Command. Gemeldet wird von den Crons badge-watch und event-watch.
 */
const MAX_MESSAGE = 150;

export default declare({
	Name: "badgealerts",
	Aliases: ["badgealert"],
	Cooldown: 3000,
	Description: "Turns announcements of new global Twitch badges and emotes on or off in this channel, optionally with your own text appended.",
	Usage: "badgealerts on [text] | off | status",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function badgealerts (context, action, ...rest) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { success: false, reply: `@${display}, this only works in a channel.` };
		}

		const current = await channel.getDataProperty("badgeAlerts");
		const choice = action?.toLowerCase();
		if (choice === "on") {
			const message = rest.join(" ").replaceAll(/\s+/g, " ").trim();
			if (message.length > MAX_MESSAGE) {
				return { success: false, reply: `@${display}, the text is too long (max ${MAX_MESSAGE} characters).` };
			}

			await channel.setDataProperty("badgeAlerts", { enabled: true, message: (message) ? message : (current?.message ?? "") });
			const text = (message) ? message : current?.message;
			return { reply: `@${display}, badge alerts are ON in #${channel.Name}${(text) ? `, text: "${text}"` : ""}.` };
		}
		else if (choice === "off") {
			await channel.setDataProperty("badgeAlerts", { enabled: false, message: current?.message ?? "" });
			return { reply: `@${display}, badge alerts are OFF in #${channel.Name}.` };
		}

		return {
			reply: `@${display}, badge alerts in #${channel.Name}: ${(current?.enabled) ? "ON" : "OFF"}${(current?.message) ? `, text: "${current.message}"` : ""}. Usage: ${context.usedPrefix}${context.invocation} on [text] | off`
		};
	},
	Dynamic_Description: null
});
