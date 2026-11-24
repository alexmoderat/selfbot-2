import { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";

// Supibots USER_ID_BREAKPOINT (User aus Logs vor Supibots Start) entfaellt hier: die Datenbank ist neu
export default declare({
	Name: "id",
	Aliases: ["uid"],
	Cooldown: 10000,
	Description: "Checks your (or someone else's) ID in the database of users - the lower the number, the earlier the user was first spotted.",
	Usage: "id [user]",
	Flags: ["mention", "pipe", "skip-banphrase"],
	Params: [],
	Whitelist_Response: null,
	Code: (async function id (context, user) {
		const targetUser = (user) ? await sb.User.get(user) : context.user;
		if (!targetUser) {
			return {
				success: false,
				reply: "No data for given user name!"
			};
		}

		let idString = "That user's ID is";
		let pronoun = "they were";
		if (targetUser.ID === context.user.ID) {
			idString = "Your ID is";
			pronoun = "you were";
		}

		let temporalReply = "first seen";
		if (targetUser.Name === context.platform.selfName) {
			temporalReply = "first brought to life as a bot";
		}

		const delta = core.Utils.timeDelta(targetUser.Started_Using);
		const now = new SupiDate();
		const { year, month, day } = new SupiDate(targetUser.Started_Using);

		let birthdayString = "";
		if (now.year > year && now.month === month && now.day === day) {
			const birthdayFace = await context.getBestAvailableEmote(["FeelsBirthdayMan"], "🥳");
			if (targetUser.Name === context.platform.selfName) {
				const robotFace = await context.getBestAvailableEmote(["MrDestructoid"], "🤖");
				birthdayString = `It's my birthday! ${birthdayFace} ${robotFace}`;
			}
			else {
				const who = (targetUser === context.user) ? "your" : "their";
				const sideEmote = await context.getBestAvailableEmote(["Clap"], "🎈");
				birthdayString = `It's ${who} account's ${now.year - year}. anniversary in my database! ${birthdayFace} ${sideEmote}`;
			}
		}

		const platformIdString = (targetUser.Twitch_ID) ? `Twitch ID: ${targetUser.Twitch_ID}` : "";
		return {
			success: true,
			reply: `${idString} ${targetUser.ID} and ${pronoun} ${temporalReply} ${delta}. ${platformIdString} ${birthdayString}`
		};
	}),
	Dynamic_Description: null
});
