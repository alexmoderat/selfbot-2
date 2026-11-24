import { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";
import { ivrUserDataSchema } from "../../utils/schemas.ts";

// Supibots commands/accountage (Block 7: Supibot-Version, sb-v2s war fast identisch)
export default declare({
	Name: "accountage",
	Aliases: ["accage"],
	Cooldown: 15000,
	Description: "Fetches the Twitch account age of a given account. If none is given, checks yours.",
	Usage: "accountage [user]",
	Flags: ["mention", "pipe"],
	Params: [],
	Whitelist_Response: null,
	Code: async function accountAge (context, user?: string) {
		const login = sb.User.normalizeUsername(user ?? context.user.Name).toLowerCase();
		const response = await core.Got.get("IVR")({
			url: "v2/twitch/user",
			searchParams: { login }
		});

		const parseResult = ivrUserDataSchema.safeParse(response.body);
		if (response.statusCode !== 200 || parseResult.error || parseResult.data.length === 0) {
			return {
				reply: "That Twitch account has no data associated with them."
			};
		}

		const creationDate = parseResult.data[0].createdAt;
		const created = new SupiDate(creationDate);

		let anniversary = "";
		const now = new SupiDate();
		const pronoun = (login.toLowerCase() === context.user.Name) ? "Your" : "Their";
		if (now.year > created.year && now.month === created.month && now.day === created.day) {
			const who = (login === context.platform.selfName) ? "my" : pronoun.toLowerCase();

			anniversary = `It's ${who} ${now.year - created.year}. Twitch anniversary! FeelsBirthdayMan Clap`;
		}

		const delta = core.Utils.timeDelta(created, false, true);
		return {
			reply: `${pronoun} Twitch account was created ${delta}. ${anniversary}`
		};
	},
	Dynamic_Description: null
});
