import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { uploadList } from "../../utils/haste.ts";
import { CHATTERS_CAP, fetchChatters, fetchChattersGql } from "../../utils/twitch-lists.ts";

/** Chatter-Liste eines Channels (sb-v2): Helix, wo der Bot moddet, sonst SmartBox-GQL */
export default declare({
	Name: "chatters",
	Aliases: ["ch"],
	Cooldown: 3000,
	Description: "Counts a channel's chatters and uploads the login list.",
	Usage: "chatters [channel]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function chatters (context, target) {
		const display = context.displayName;
		const channel = (target ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();

		const user = (channel) ? await fetchTwitchUser(channel).catch(() => null) : null;
		if (!user) {
			return { reply: `@${display}, channel "${channel}" not found.` };
		}

		let res;
		try {
			res = await fetchChatters(user.id, sb.Platform.getAsserted("twitch").selfId);
			if (res.forbidden) {
				res = (await fetchChattersGql(channel)) ?? res;
			}
		}
		catch (e) {
			const message = (e instanceof Error) ? e.message : String(e);
			console.warn(`[chatters] ${channel}: ${message}`);
			return { reply: `@${display}, ${message}` };
		}

		if (res.forbidden) {
			return { reply: `@${display}, no mod rights in #${channel} — Twitch only gives out the chatter list to moderators.` };
		}
		if (res.names.length === 0) {
			return { reply: `@${display}, #${channel}: 0 chatter(s)` };
		}

		const sorted = res.names.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
		const capped = (res.names.length >= CHATTERS_CAP) ? ` (capped at ${CHATTERS_CAP})` : "";
		try {
			const url = await uploadList(`Chatters #${channel}`, sorted);
			return { reply: `@${display}, #${channel}: ${res.total.toLocaleString("en-US")} chatter(s)${capped} — ${url}` };
		}
		catch {
			return { reply: `@${display}, #${channel}: ${res.total.toLocaleString("en-US")} chatter(s)${capped} (upload failed)` };
		}
	},
	Dynamic_Description: null
});
