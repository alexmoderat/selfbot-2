import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { getChannelRoles } from "../../utils/roles-tv.ts";

/**
 * Mod- oder VIP-Liste eines Channels, aus sb-v2. Ohne eigene Rollen-Sammlung immer live von roles.tv
 * (alexmoderat, 23.10.2026: "rollen brauchen wir gar nicht speichern") - der live:-Parameter entfaellt damit.
 */
export default declare({
	Name: "mods",
	Aliases: ["vips", "modlist", "viplist"],
	Cooldown: 3000,
	Description: "Mod or VIP list of a channel (live via roles.tv).",
	Usage: "mods [channel] | vips [channel]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function mods (context, target) {
		const display = context.displayName;
		const role = (context.invocation === "vips" || context.invocation === "viplist") ? "vip" : "mod";
		const channel = (target ?? context.channel?.Name ?? "").replace(/^[@#]+/, "").toLowerCase();

		const list = (channel) ? await getChannelRoles(channel, role) : null;
		if (!list) {
			return { reply: `@${display}, channel "${channel}" not found.` };
		}

		const label = (role === "mod") ? "Mod" : "VIP";
		if (list.entries.length === 0) {
			return { reply: `@${display}, #${channel} has no ${label}s according to Twitch.` };
		}

		const logins = list.entries.map(i => i.login);
		const source = "live via roles.tv";
		return { reply: `@${display}, ${logins.length} ${label}s in #${channel} (${source}): ${await listOrLink(logins, `${label}s in #${channel} (${source})`)}` };
	},
	Dynamic_Description: null
});
