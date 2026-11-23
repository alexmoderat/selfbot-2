import { declare } from "../../classes/command.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";

/**
 * Follow-Bot-Schutz an/aus, opt-in je Channel (Modul follow-protection), aus sb-v2. Bannt neue Follower nur,
 * wenn zufaelliger Name UND Standard-Profilbild zusammenkommen (Vorfall kletztenbrot, 15.08.2026), dazu
 * CatQuery-Watchlist und Fake-Live-Erkennung. Einschalten abonniert channel.follow fuer den Channel.
 */
export default declare({
	Name: "followprotection",
	Aliases: ["followprotect"],
	Cooldown: 3000,
	Description: "Toggles automatic banning of likely follow-bot accounts (name pattern + default avatar).",
	Usage: "followprotection on | off",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function followprotection (context, sub) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const value = sub?.toLowerCase();
		if (value !== "on" && value !== "off") {
			const enabled = await channel.getDataProperty("followProtection");
			return { reply: `@${display}, follow-bot protection is ${(enabled) ? "ON" : "OFF"}. Usage: ${context.usedPrefix}${context.invocation} on | off` };
		}

		await channel.setDataProperty("followProtection", value === "on");
		if (value === "on") {
			const subscribed = await (context.platform as TwitchPlatform).subscribeFollows(channel);
			if (!subscribed) {
				return { reply: `@${display}, follow-bot protection turned ON, but subscribing to follow events failed — am I a moderator here?` };
			}
		}

		return { reply: `@${display}, follow-bot protection turned ${value.toUpperCase()}.` };
	},
	Dynamic_Description: null
});
