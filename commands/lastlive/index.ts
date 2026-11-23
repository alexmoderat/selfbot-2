import { declare } from "../../classes/command.ts";
import { DEFAULT_TEMPLATE } from "../../utils/lastlive-data.ts";
import { resolveVariables } from "../../utils/variables.ts";

/**
 * Wann ein Channel zuletzt live war (ninou2, 02.10.2026, Alias "ll"). Die Logik steckt in utils/lastlive-data.ts, der Text in
 * einer Vorlage mit {ll_*}-Variablen: als Custom Command "!ll" in den Channels (alexmoderat, 22.11.2026: "ich moechte aber
 * custom cmd"). Dieser Command bleibt fuer "sb ll" und nutzt die Vorlage des Custom Commands "!ll" im aktuellen Channel
 * (Aenderungen dort gelten auch hier), sonst die Standardvorlage.
 */
const template = async (channelId: number | null) => {
	try {
		const channel = (channelId) ? sb.Channel.get(channelId) : null;
		return (channel && (await sb.modules.customCommands.get(channel, "!ll"))?.Response) || DEFAULT_TEMPLATE;
	}
	catch {
		return DEFAULT_TEMPLATE;
	}
};

export default declare({
	Name: "lastlive",
	Aliases: ["ll"],
	Cooldown: 3000,
	Description: "When a channel last went live (start, end and length from the latest VOD or the recorded streaming days). The yearly stream count is shown for channels tracked via streaktrack. Defaults to the current channel.",
	Usage: "lastlive [channel]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function lastlive (context, ...args) {
		const channelName = context.channel?.Name ?? "";
		const text = sb.modules.customCommands.formatResponse(await template(context.channel?.ID ?? null), context.user.Name, channelName);
		return { reply: await resolveVariables(text, args, { channel: channelName, twitchId: context.channel?.Specific_ID, sender: { name: context.user.Name } }) };
	},
	Dynamic_Description: null
});
