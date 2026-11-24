import { defineCron } from "../../classes/cron.ts";

/** Baut das kanaluebergreifende Mod-Leaderboard alle 6 h neu auf (aus sb-v2, rein lesend) */
export default defineCron({
	name: "mod-leaderboard",
	expression: "0 15 */6 * * *",
	description: "Rebuilds the cross-channel moderator leaderboard every 6 hours.",
	code: async function modLeaderboard () {
		const platform = sb.Platform.getAsserted("twitch");
		const channels = sb.Channel.getJoinableForPlatform(platform).map(i => i.Name);
		await sb.modules.modLeaderboard.refresh(channels, platform.selfName);
	}
});
