import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * ASCII-Art-Spam (Block-/Box-Drawing-/Braille-Zeichen als "Bild"), aus sb-v2. alexmoderat, 18.09.2026: "Kannst du im
 * bot einbauen das er ascii zeug moderiert?" - Anlass ein Braille-Art-Wall, AutoMod war aus. Diese Unicode-Bereiche
 * kommen in Woertern, Emotes oder Emoji nicht vor, ein Zeichen-Anteil reicht ohne Wortliste.
 */
const ART_CHAR = /[─-╿▀-▟■-◿⠀-⣿\u{1FB00}-\u{1FBFF}]/gu;
const MIN_ART_CHARS = 12;
const MIN_ART_RATIO = 0.25;
const TIMEOUT = 600;

export const isAsciiArtSpam = (message: string): boolean => {
	const matches = message.match(ART_CHAR);
	if (!matches || matches.length < MIN_ART_CHARS) {
		return false;
	}

	return (matches.length / message.length) >= MIN_ART_RATIO;
};

export default defineChatModule({
	name: "ascii-art-filter",
	description: "Times out Braille/block/box-drawing ASCII art spam - only in the bot's own channel.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, data, platform } = context;
			// alexmoderat, 18.09.2026: "wollte das eigentlich nur für meinen channel"
			if (channel.Name !== platform.selfName.toLowerCase() || !user.Twitch_ID || user.Twitch_ID === platform.selfId) {
				return;
			}
			else if (isTrustedSender(rolesFromBadges(user.Name, data.badges)) || !isAsciiArtSpam(message)) {
				return;
			}

			const reason = formatAutoBanReason("ASCII art spam", platform.selfName);
			console.warn(`[ascii-art-filter] ${user.Name} in #${channel.Name}`);
			await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, user.Twitch_ID, user.Name), {
				reason,
				publicReason: reason,
				duration: TIMEOUT,
				status: "ASCII_ART"
			});
		}
	}
});
