import { declare } from "../../classes/command.ts";
import { baseUrl } from "../../utils/user-tokens.ts";

/**
 * Link zum Dashboard (ninou2, 27.10.2026: "should be command : !botwebsite !bw" - dort Commands mit Beschreibung
 * sehen und Custom Commands verwalten, "just like the fossa custom command menu").
 */
// Direkt aufs Dashboard: ohne Sitzung fuehrt es zum Login, mit Sitzung gleich hinein (ninou2: "wrong link")
export const formatBotWebsite = (url: string) => `bot website: ${url}/dashboard (log in with Twitch) - all commands with descriptions, manage custom commands, banphrases and notifications.`;

export default declare({
	Name: "botwebsite",
	Aliases: ["bw"],
	Cooldown: 5000,
	Description: "Posts the link to the bot's website (command list, custom commands, banphrases, notifications).",
	Usage: "botwebsite | bw",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: function botWebsite () {
		const url = baseUrl();
		if (!url) {
			return Promise.resolve({ success: false, reply: "The bot website is not configured." });
		}

		return Promise.resolve({ reply: formatBotWebsite(url) });
	},
	Dynamic_Description: null
});
