import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { getBanStatusBatch } from "../../utils/twitch-gql.ts";

/**
 * Prueft die wegen Sperre verlassenen Channels von Hand nach, aus sb-v2: ein GQL-Batch, und wer wieder aktiv ist,
 * wird gleich wieder betreten (vorheriger Mode).
 */
export default declare({
	Name: "checksuspended",
	Aliases: [],
	Cooldown: 3000,
	Description: "Re-checks channels marked as suspended and rejoins reactivated ones.",
	Usage: "checksuspended",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function checksuspended (context) {
		const display = context.displayName;
		const platform = context.platform as TwitchPlatform;
		const list = await sb.modules.channelSuspension.listSuspended(platform);
		if (list.length === 0) {
			return { reply: `@${display}, no banned channels recorded.` };
		}

		let status: Awaited<ReturnType<typeof getBanStatusBatch>>;
		try {
			status = await getBanStatusBatch(list.map(i => i.channel.Name));
		}
		catch {
			return { reply: `@${display}, the Twitch lookup failed, please try again later.` };
		}

		const revived = [];
		for (const { channel } of list) {
			const info = status.get(channel.Name);
			if (info && !info.banned && await sb.modules.channelSuspension.reactivateChannel(channel, platform)) {
				revived.push(channel.Name);
			}
		}

		if (revived.length === 0) {
			return { reply: `@${display}, checked ${list.length} channel(s), all still banned.` };
		}

		return { reply: `@${display}, checked ${list.length} · active again: ${(revived.length > 0) ? await listOrLink(revived, "Reactivated channels") : "none"} · still banned: ${list.length - revived.length}` };
	},
	Dynamic_Description: null
});
