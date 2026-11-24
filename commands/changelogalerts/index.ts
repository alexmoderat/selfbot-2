import { declare } from "../../classes/command.ts";

/**
 * Meldungen zum Twitch-Developer-Changelog pro Channel ein- und ausschalten (alexmoderat/ninou2, 24.11.2026: Chat-Benachrichtigung
 * wie bei NotedBot). Gemeldet wird vom Cron changelog-watch aus dem offiziellen RSS-Feed, standardmaessig aus.
 */
const MAX_MESSAGE = 150;

export default declare({
	Name: "changelogalerts",
	Aliases: ["changelogalert", "changelog"],
	Cooldown: 3000,
	Description: "Turns announcements of new Twitch developer changelog entries on or off in this channel, optionally with your own text appended.",
	Usage: "changelogalerts on [text] | off | status",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function changelogalerts (context, action, ...rest) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { success: false, reply: `@${display}, this only works in a channel.` };
		}

		const current = await channel.getDataProperty("changelogAlerts");
		const choice = action?.toLowerCase();
		if (choice === "on") {
			const message = rest.join(" ").replaceAll(/\s+/g, " ").trim();
			if (message.length > MAX_MESSAGE) {
				return { success: false, reply: `@${display}, the text is too long (max ${MAX_MESSAGE} characters).` };
			}

			await channel.setDataProperty("changelogAlerts", { enabled: true, message: (message) ? message : (current?.message ?? "") });
			const text = (message) ? message : current?.message;
			return { reply: `@${display}, changelog alerts are ON in #${channel.Name}${(text) ? `, text: "${text}"` : ""}.` };
		}
		else if (choice === "off") {
			await channel.setDataProperty("changelogAlerts", { enabled: false, message: current?.message ?? "" });
			return { reply: `@${display}, changelog alerts are OFF in #${channel.Name}.` };
		}

		return {
			reply: `@${display}, changelog alerts in #${channel.Name}: ${(current?.enabled) ? "ON" : "OFF"}${(current?.message) ? `, text: "${current.message}"` : ""}. Usage: ${context.usedPrefix}${context.invocation} on [text] | off`
		};
	},
	Dynamic_Description: null
});
