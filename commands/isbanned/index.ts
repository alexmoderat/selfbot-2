import { declare } from "../../classes/command.ts";
import { getUserInfo } from "../../utils/twitch-gql.ts";

const REASONS: Record<string, string> = {
	TOS_INDEFINITE: "ToS Indefinite",
	TOS_TEMPORARY: "ToS Temporary",
	DMCA: "DMCA Violation",
	DEACTIVATED: "Account deactivated"
};

/** Ist ein Account von Twitch gesperrt? (aus sb-v2, oeffentliches GQL - ohne Zeitpunkt, den liefert GQL nicht) */
export default declare({
	Name: "isbanned",
	Aliases: ["isban"],
	Cooldown: 3000,
	Description: "Checks whether an account is banned by Twitch.",
	Usage: "isbanned <user>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function isbanned (context, target) {
		const display = context.displayName;
		const login = (target ?? "").toLowerCase().replace(/^[@#]+/, "").trim();
		const user = await getUserInfo(login);
		if (!user) {
			return { reply: `@${display}, user not found.` };
		}
		else if (!user.banned) {
			return { reply: `@${display}, ${user.displayName} | IsBanned: False` };
		}

		const reason = REASONS[user.banReason ?? ""] ?? user.banReason ?? "Unknown";
		return { reply: `@${display}, ${user.displayName} | IsBanned: True - (${reason})` };
	},
	Dynamic_Description: null
});
