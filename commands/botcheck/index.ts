import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { banUser, targetFromChannel } from "../../singletons/moderation.ts";
import * as botList from "../../singletons/twitchinsights-bots.ts";

/**
 * Abgleich mit der TwitchInsights-Botliste, aus sb-v2.
 *   botcheck <user>   nachsehen
 *   botban <user>     bannen, wenn er drinsteht - nur im Sammel-Channel, sonst waere ein Vertipper teuer
 */
const BOTBAN_CHANNEL = "alex_sbottats";
const EXCLUDED = new Set(["tackling"]);

export default declare({
	Name: "botcheck",
	Aliases: ["botban"],
	Cooldown: 3000,
	Description: "Checks the TwitchInsights bot list; botban bans a listed bot.",
	Usage: "botcheck <user> | botban <user>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	initialize: async () => {
		await botList.initialize();
	},
	Code: async function botcheck (context, targetRaw) {
		const display = context.displayName;
		const target = targetRaw?.toLowerCase().replace(/^[@#]+/, "").trim();
		if (!target) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <user>` };
		}

		const isListed = botList.isListedBot(target);
		if (context.invocation === "botcheck") {
			return { reply: `@${display}, ${target} ${(isListed) ? "is" : "is NOT"} on the TwitchInsights bot list.` };
		}

		if (EXCLUDED.has(target)) {
			return { reply: `@${display}, ${target} is excluded.` };
		}
		else if (context.channel?.Name !== BOTBAN_CHANNEL) {
			return { reply: `@${display}, botban only works in #${BOTBAN_CHANNEL}.` };
		}
		else if (!isListed) {
			return { reply: `@${display}, ${target} is not on the bot list.` };
		}

		const user = await fetchTwitchUser(target);
		if (!user) {
			return { reply: `@${display}, user not found.` };
		}

		const ok = await banUser(targetFromChannel(context.channel, user.id, user.login), {
			reason: "TwitchInsights bot list. automated by alexmoderat",
			status: "BOTBAN"
		});
		return { reply: (ok) ? `@${display}, ${target} banned.` : `@${display}, ban failed for ${target}.` };
	},
	Dynamic_Description: null
});
