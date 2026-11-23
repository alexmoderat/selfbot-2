import { declare } from "../../classes/command.ts";
import { describeFailure, updateBroadcastSettings } from "../../utils/broadcast-settings.ts";
import { fetchChannelInfo } from "../../utils/twitch-info.ts";

/** Stream-Titel des aktuellen Channels setzen, ohne Argument anzeigen (ninou2, 17.09.2026), aus sb-v2 */
export default declare({
	Name: "settitle",
	Aliases: ["titlechange", "tch"],
	Cooldown: 3000,
	Description: "Sets the stream title of the current channel, or shows the current one without an argument.",
	Usage: "settitle [new title]",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function setTitle (context, ...words) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const title = words.join(" ").trim();
		if (!title) {
			const info = (channel.Specific_ID) ? await fetchChannelInfo(channel.Specific_ID).catch(() => null) : null;
			if (!info) {
				return { reply: `@${display}, Usage: ${context.invocation} <new title>` };
			}
			return { reply: `@${display}, current title: "${info.title}"${(info.game) ? ` (Category: ${info.game})` : ""}` };
		}

		const result = await updateBroadcastSettings(channel, { title });
		if (!result.ok) {
			return { reply: describeFailure(result, display) };
		}

		// ninou2, 06.10.2026: "add plese what the new title is"
		return { reply: `@${display}, title updated: " ${title} "` };
	},
	Dynamic_Description: null
});
