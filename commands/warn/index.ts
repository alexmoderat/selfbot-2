import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";

/** Twitch-Verwarnung ueber Helix (aus sb-v2). Helix wirft hier keine Fehler - der Status wird geprueft */
export default declare({
	Name: "warn",
	Aliases: null,
	Cooldown: 3000,
	Description: "Warns a user through Twitch's warning API.",
	Usage: "warn <username> [reason]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function warn (context, targetRaw, ...reasonWords) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel?.Specific_ID) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const target = (targetRaw ?? "").toLowerCase().replace("@", "");
		const reason = reasonWords.join(" ") || "No reason provided";
		const user = await fetchTwitchUser(target);
		if (!user) {
			return { reply: `@${display}, User "${target}" not found.` };
		}

		const response = await core.Got.get("Helix")<{ message?: string; }>({
			method: "POST",
			url: "moderation/warnings",
			searchParams: { broadcaster_id: channel.Specific_ID, moderator_id: context.platform.selfId },
			json: { data: { user_id: user.id, reason } }
		});

		if (!response.ok) {
			return { reply: `@${display}, Error ${response.statusCode}: ${response.body.message ?? "unknown error"}` };
		}

		return { reply: `@${display}, ⚠️ ${user.display_name} has been warned · Reason: ${reason}` };
	},
	Dynamic_Description: null
});
