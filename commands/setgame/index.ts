import { declare } from "../../classes/command.ts";
import { describeFailure, searchGameId, updateBroadcastSettings } from "../../utils/broadcast-settings.ts";

/** Kategorie des aktuellen Channels setzen, aus sb-v2 (ninou2, 06.10.2026: !gamechange / !gc) */
export default declare({
	Name: "setgame",
	Aliases: ["game", "setcategory", "gamechange", "gc"],
	Cooldown: 3000,
	Description: "Sets the category of the current channel.",
	Usage: "setgame <game>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function setGame (context, ...words) {
		const display = context.displayName;
		const channel = context.channel;
		const gameName = words.join(" ").trim();
		if (!channel || !gameName) {
			return { reply: `@${display}, Usage: ${context.invocation} <game>` };
		}

		const gameId = await searchGameId(gameName);
		if (!gameId) {
			return { reply: `@${display}, game "${gameName}" not found.` };
		}

		const result = await updateBroadcastSettings(channel, { gameId, gameName });
		if (!result.ok) {
			return { reply: describeFailure(result, display) };
		}

		return { reply: `@${display}, game updated to "${gameName}".` };
	},
	Dynamic_Description: null
});
