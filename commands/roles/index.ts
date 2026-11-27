import { declare } from "../../classes/command.ts";
import { uploadList } from "../../utils/haste.ts";
import { isLogin } from "../../utils/role-crawl.ts";
import { formatRoleLookup, groupRoles, type RoleRow } from "../../utils/role-lookup.ts";

/**
 * Eigener Rollen-Lookup aus dem Bestand des Rollen-Crawlers (alexmoderat, 27.11.2026: "machen wir maybe n eignen roles
 * lookup" - "Jo" zum Chat-Command). Gezaehlt werden nur noch aktive Eintraege in Channels, die es zuletzt noch gab.
 * Gesucht wird ueber den Login; Eintraege unter einem frueheren Namen zaehlen erst nach dem naechsten Lesen des Channels.
 */
export default declare({
	Name: "roles",
	Aliases: [],
	Cooldown: 10_000,
	Description: "In which known channels a user is a moderator or VIP, from the bot's own role data.",
	Usage: "roles [user]",
	Flags: ["opt-out"],
	Params: [],
	Whitelist_Response: null,
	Code: async function roles (context, targetRaw) {
		const display = context.displayName;
		const target = (targetRaw ?? context.user.Name).toLowerCase().replace(/^[@#]+/, "");
		if (!isLogin(target)) {
			return { success: false, reply: "That's not a valid username!" };
		}

		const rows = await core.Query.raw(`
			SELECT e.Channel_Login, e.Role
			FROM selfbot2_data.Role_Entry e
			JOIN selfbot2_data.Role_Crawl_Channel c ON c.Login = e.Channel_Login
			WHERE e.User_Login = '${core.Query.escapeString(target)}' AND e.Removed_At IS NULL AND c.Missing = 0
		`) as RoleRow[];

		const [{ checked }] = await core.Query.raw(
			"SELECT COUNT(*) AS checked FROM selfbot2_data.Role_Crawl_Channel WHERE Last_Crawled IS NOT NULL AND Missing = 0"
		) as { checked: number | bigint; }[];

		const lists = groupRoles(rows);
		const parts = await Promise.all((["mod", "vip"] as const).map(async role => ({
			role,
			count: lists[role].length,
			url: (lists[role].length > 0)
				? await uploadList(`${target} — ${(role === "mod") ? "moderator" : "VIP"} channels (own data)`, lists[role])
				: null
		})));

		return { reply: `@${display}, ${formatRoleLookup(target, parts, Number(checked))}` };
	},
	Dynamic_Description: null
});
