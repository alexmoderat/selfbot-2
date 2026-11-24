import { declare } from "../../classes/command.ts";
import { uploadList } from "../../utils/haste.ts";

/**
 * Wer in den meisten unserer Channels Mod ist (ninou2, 19.08.2026: "is there a leaderboard for most mod a twitch
 * chatter have, without counting famous bots"), aus sb-v2. Liest den Stand von crons/mod-leaderboard, baut bei leerem
 * Stand (frischer Start) einmal selbst auf.
 */
export default declare({
	Name: "modleaderboard",
	Aliases: ["modlb"],
	Cooldown: 3000,
	Description: "Who moderates the most of our channels (excluding known bots).",
	Usage: "modleaderboard",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function modLeaderboard (context) {
		const display = context.displayName;
		let { entries, builtAt } = await sb.modules.modLeaderboard.getTop(10);

		if (entries.length === 0) {
			// Immer die Twitch-Channels, auch wenn der Aufruf aus der Net-Konsole kommt
			const twitch = sb.Platform.getAsserted("twitch");
			const channels = sb.Channel.getJoinableForPlatform(twitch).map(i => i.Name);
			if (channels.length === 0) {
				return { reply: `@${display}, no channel data available yet.` };
			}

			await sb.modules.modLeaderboard.refresh(channels, twitch.selfName);
			({ entries, builtAt } = await sb.modules.modLeaderboard.getTop(10));
			if (entries.length === 0) {
				return { reply: `@${display}, could not build the leaderboard right now.` };
			}
		}

		const lines = entries.map((i, index) => `${index + 1}. ${i.login} — ${i.count} channels`);
		const url = await uploadList("Mod leaderboard", lines);
		const age = (builtAt) ? Math.round((Date.now() - builtAt) / 60000) : null;
		return { reply: `@${display}, mod leaderboard${(age !== null) ? ` (${age}m old)` : ""}: ${url}` };
	},
	Dynamic_Description: null
});
