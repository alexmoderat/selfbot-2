import { declare } from "../../classes/command.ts";
import { canJoinOrPart } from "../../utils/join-access.ts";

/**
 * Channel betreten oder verlassen, aus sb-v2. part merkt sich den Grund "manual", damit auto-join den Channel nicht
 * gleich wieder betritt (Vorfall #wiihxhx, 01.08.2026). Ein Tippfehler bei part meldet "not in", statt still als
 * Erfolg durchzugehen (Vorfall #okayfionaa, 15.08.2026).
 */
export default declare({
	Name: "join",
	Aliases: ["part"],
	Cooldown: 3000,
	Description: "Join or leave a channel.",
	Usage: "join <channel> | part [channel]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function join (context, targetRaw) {
		const display = context.displayName;
		const isPart = (context.invocation === "part");
		const target = (targetRaw ?? ((isPart) ? context.channel?.Name : null))?.replace(/^#+/, "").toLowerCase();
		if (!target) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <channel>` };
		}

		const { administrator } = await context.getUserPermissions();
		if (!canJoinOrPart(context.user.Name, target, administrator)) {
			return { reply: `@${display}, you can only ${(isPart) ? "part" : "join"} your own channel.` };
		}

		if (isPart) {
			const channel = sb.Channel.get(target, sb.Platform.getAsserted("twitch"));
			if (!channel || channel.Mode === "Inactive") {
				return { reply: `@${display}, not in #${target}.` };
			}
			else if (sb.modules.channelManager.isProtected(channel)) {
				return { reply: `@${display}, #${target} is protected and can't be left.` };
			}

			await sb.modules.channelManager.partChannel(channel);
			return { reply: `@${display}, parted #${target}` };
		}

		try {
			const result = await sb.modules.channelManager.joinByLogin(target);
			if (result.status === "notfound") {
				return { reply: `@${display}, join failed for #${target}: channel not found.` };
			}
			else if (result.status === "blocked") {
				return { reply: `@${display}, join failed for #${target}: this channel is blocked${(result.reason) ? ` (${result.reason})` : ""}.` };
			}
			else if (result.status === "already") {
				return { reply: `@${display}, already in #${result.channel.Name}` };
			}

			return { reply: `@${display}, joined #${result.channel.Name}` };
		}
		catch (e) {
			return { reply: `@${display}, join failed for #${target}: ${(e as Error).message}` };
		}
	},
	Dynamic_Description: null
});
