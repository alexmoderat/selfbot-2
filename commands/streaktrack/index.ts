import { declare } from "../../classes/command.ts";
import { ordinal } from "../../utils/streamer-streak.ts";

/** "10th sep 2026" (ninou2, 29.09.2026) */
export const fmtAddedAt = (addedAt: string) => {
	const d = new Date(addedAt);
	const month = d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }).toLowerCase();
	return `${ordinal(d.getUTCDate())} ${month} ${d.getUTCFullYear()}`;
};

/**
 * Channels, die der Cron streamer-streak zusaetzlich per Helix pollt (ohne Join/Mod), aus sb-v2. Fuer alle (alexmoderat,
 * 29.09.2026: "können ruhig alle"), mit "!" aufrufbar (ninou2, 06.10.2026). Existenz wird geprueft - sonst landete jeder
 * Tippfehler in der Liste und nichts wuerde je getrackt.
 */
export default declare({
	Name: "streaktrack",
	Aliases: ["st"],
	Cooldown: 3000,
	Description: "Manage extra channels the streak tracker follows.",
	Usage: "streaktrack add <channel> | remove <channel> | list",
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function streaktrack (context, sub, target) {
		const display = context.displayName;
		const action = sub?.toLowerCase();

		if (action === "list") {
			const entries = await sb.modules.streamTracking.streamData.listExtraChannels();
			if (entries.length === 0) {
				return { reply: `@${display}, no extra channels tracked.` };
			}

			const url = await sb.modules.streamTracking.streamData.uploadList("Extra tracked channels (streamer streak)", entries.map(i => `${i.channel} ( added by ${i.addedBy} on ${fmtAddedAt(i.addedAt)} )`));
			return { reply: `@${display}, tracking ${entries.length} extra: ${url}` };
		}
		else if (action !== "add" && action !== "remove") {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} add <channel> | remove <channel> | list` };
		}

		const channel = target?.replace(/^[@#]+/, "").toLowerCase().trim();
		if (!channel) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${action} <channel>` };
		}

		const id = await sb.modules.streamTracking.streamData.fetchUserId(channel);
		if (action === "remove") {
			const removed = await sb.modules.streamTracking.streamData.removeExtraChannel(id, channel);
			return { reply: `@${display}, ${(removed) ? `${channel} removed from extra tracking.` : `${channel} wasn't in the extra tracking list.`}` };
		}
		else if (!id) {
			return { reply: `@${display}, no Twitch account named "${channel}" exists.` };
		}

		const { existed, addedAt } = await sb.modules.streamTracking.streamData.addExtraChannel(id, channel, context.user.Name);
		const since = `(started tracking on ${fmtAddedAt(addedAt)})`;
		return {
			reply: (existed)
				? `@${display}, ${channel} is already being tracked. ${since}`
				: `@${display}, now tracking ${channel}'s streaming streak. ${since}`
		};
	},
	Dynamic_Description: null
});
