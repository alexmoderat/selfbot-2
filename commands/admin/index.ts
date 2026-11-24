import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";

/**
 * Bot-Administratoren verwalten, aus sb-v2. Im selfbot ist "Administrator" Supibots User-Eigenschaft `administrator`
 * (User_Alias_Data) - der User wird ueber die Twitch-ID angelegt, damit ein Namenswechsel die Rechte nicht kostet.
 */
type AdminRow = { Name: string; };

export default declare({
	Name: "admin",
	Aliases: [],
	Cooldown: 3000,
	Description: "Manage bot admins.",
	Usage: "admin <add|remove|list> [username]",
	Flags: ["owner"],
	Params: [],
	Whitelist_Response: null,
	Code: async function admin (context, sub, targetRaw) {
		const action = sub?.toLowerCase();
		const target = targetRaw?.toLowerCase().replace("@", "");

		if (action === "list") {
			const rows = await core.Query.getRecordset<AdminRow[]>(rs => rs
				.select("User_Alias.Name AS Name")
				.from("selfbot2_core", "User_Alias_Data")
				.join({ toDatabase: "selfbot2_core", toTable: "User_Alias", on: "User_Alias_Data.User_Alias = User_Alias.ID" })
				.where("Property = %s", "administrator")
				.where("Value = %s", "true")
				.orderBy("User_Alias.Name ASC")
			);

			return { reply: (rows.length > 0) ? `Bot admins (${rows.length}): ${await listOrLink(rows.map(i => i.Name), "Bot admins")}` : "No bot admins configured." };
		}
		else if (action !== "add" && action !== "remove") {
			return { reply: `Usage: ${context.usedPrefix}${context.invocation} add/remove/list <username>` };
		}
		else if (!target) {
			return { reply: `Usage: ${context.usedPrefix}${context.invocation} ${action} <username>` };
		}

		if (action === "add") {
			const twitchUser = await fetchTwitchUser(target).catch(() => null);
			if (!twitchUser) {
				return { reply: `${target} not found on Twitch.` };
			}

			const user = await sb.User.getOrCreate(twitchUser.login, { twitchId: twitchUser.id });
			if ((await user.getDataProperty("administrator")) === true) {
				return { reply: `${target} is already a bot admin.` };
			}

			await user.setDataProperty("administrator", true);
			return { reply: `${twitchUser.login} (${twitchUser.id}) has been added as bot admin.` };
		}

		const user = await sb.User.get(target);
		if (!user || (await user.getDataProperty("administrator")) !== true) {
			return { reply: `${target} is not a bot admin.` };
		}
		else if (user.ID === context.user.ID) {
			return { reply: "You can't remove yourself." };
		}

		await user.setDataProperty("administrator", null);
		return { reply: `${target} has been removed from bot admins.` };
	},
	Dynamic_Description: null
});
