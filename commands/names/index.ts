import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { getKnownNames } from "../../utils/catquery-api.ts";

/** Fruehere Usernamen eines Accounts ueber CatQuery - nuetzlich gegen Ban-Evasion per Namensaenderung (aus sb-v2) */
export default declare({
	Name: "names",
	Aliases: ["pastnames", "namehistory"],
	Cooldown: 3000,
	Description: "Shows known past usernames of an account (via CatQuery).",
	Usage: "names <user>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function names (context, targetRaw) {
		const display = context.displayName;
		const target = targetRaw?.replace("@", "").toLowerCase();
		if (!target) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <user>` };
		}

		const list = (await getKnownNames(target)).map(i => i.name).filter(i => i.toLowerCase() !== target).slice(0, 10);
		if (list.length === 0) {
			return { reply: `@${display}, no known past usernames for ${target}.` };
		}

		return { reply: `@${display}, known past usernames for ${target} (${list.length}): ${await listOrLink(list, `Past usernames of ${target}`)}` };
	},
	Dynamic_Description: null
});
