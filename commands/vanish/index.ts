import { declare } from "../../classes/command.ts";
import { MODERATOR_BADGES } from "../../utils/text-analysis.ts";
import { banUser, targetFromChannel } from "../../singletons/moderation.ts";

export default declare({
	Name: "vanish",
	Aliases: ["v"],
	Cooldown: 60000,
	Description: "Twitch only: times the user out for 1 second. Only works if the bot is a Twitch moderator.",
	Usage: "vanish",
	Flags: ["no-prefix", "skip-banphrase"],
	Params: [],
	Whitelist_Response: null,
	Code: (async function vanish (context) {
		if (context.platform.name !== "twitch") {
			return {
				success: false,
				reply: "You cannot vanish outside of Twitch!"
			};
		}
		else if (context.channel === null) {
			return {
				success: false,
				reply: "Vanishing is impossible in private messages!"
			};
		}
		else if (context.channel.Mode !== "Moderator") {
			return {
				success: false,
				reply: "I cannot make you vanish here, as I'm not a moderator!"
			};
		}

		const badges = new Set((context.platformSpecificData?.badges ?? []).map(i => i.set_id));
		if ([...MODERATOR_BADGES].some(i => badges.has(i))) {
			return {
				success: false,
				reply: "I cannot time moderators out! monkaS"
			};
		}
		else if (badges.has("broadcaster")) {
			const emote = await context.getBestAvailableEmote(["PepeLaugh", "pepeLaugh", "LuL"], "😄");
			return {
				success: false,
				reply: `Why are you trying to vanish in your own channel? ${emote}`
			};
		}
		else if (badges.has("staff")) {
			return {
				success: false,
				reply: "I cannot time Twitch staff out! monkaS"
			};
		}

		const ok = (context.user.Twitch_ID)
			? await banUser(targetFromChannel(context.channel, context.user.Twitch_ID, context.user.Name), { reason: "Vanished", duration: 1, skipLog: true })
			: false;

		if (!ok) {
			const emote = await context.getBestAvailableEmote(["LULE", "LULW", "LuL", "LUL"], "😄");
			return {
				success: false,
				reply: `Could not time you out, because Twitch said nothing and left! ${emote}`
			};
		}

		return {
			success: true,
			reply: null
		};
	}),
	Dynamic_Description: null
});
