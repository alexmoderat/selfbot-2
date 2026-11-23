import { declare } from "../../classes/command.ts";
import { formatDuration } from "../../utils/duration.ts";
import { checkRole } from "../../utils/roles-tv.ts";

/** Seit wann jemand Mod (mc) oder VIP (vc) eines Channels ist, aus sb-v2s modcheck (roles.tv, GQL fuer fehlendes grantedAt) */

/** "mc user channel", "mc channel user" mit #, "mc #channel" - ohne # gilt user channel */
export const resolveArgs = (a: string | undefined, b: string | undefined, caller: string) => {
	const clean = (s: string | undefined) => String(s ?? "").toLowerCase().replace(/^[@#]+/, "").trim();
	if (!b) {
		return { user: caller, channel: clean(a) };
	}
	if (String(a).startsWith("#")) {
		return { user: clean(b), channel: clean(a) };
	}
	return { user: clean(a), channel: clean(b) };
};

export default declare({
	Name: "mc",
	Aliases: ["vc"],
	Cooldown: 3000,
	Description: "Shows since when a user has been mod (mc) or VIP (vc) of a channel.",
	Usage: "mc <user> <channel> | vc <user> <channel>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function modCheck (context, first, second) {
		const display = context.displayName;
		const isVip = (context.invocation === "vc");
		const label = (isVip) ? "VIP" : "mod";

		const { user, channel } = resolveArgs(first, second, context.user.Name);
		if (!channel) {
			return { reply: `@${display}, Usage: ${context.invocation} <user> <channel>` };
		}

		const result = await checkRole(channel, user, (isVip) ? "vip" : "mod");
		if (!result) {
			return { reply: `@${display}, channel "${channel}" not found.` };
		}

		const { found, entry, list } = result;
		if (!found && list.entries.length === 0) {
			return { reply: `@${display}, #${channel} has no ${label}s.` };
		}
		if (!found) {
			return { reply: `@${display}, ${user} is not a ${label} in #${channel}.` };
		}
		if (!entry?.grantedAt) {
			return { reply: `@${display}, ${entry?.displayName ?? user} is a ${label} of #${channel}. (grant time unknown — not available from any source)` };
		}

		const granted = new Date(entry.grantedAt);
		const dateStr = granted.toLocaleString("en-GB", {
			day: "2-digit", month: "2-digit", year: "numeric",
			hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC"
		});
		return {
			reply: `@${display}, ${entry.displayName ?? user} is a ${label} of #${channel}. `
				+ `Granted ${formatDuration(Date.now() - granted.getTime())} ago. (${dateStr} UTC)`
		};
	},
	Dynamic_Description: null
});
