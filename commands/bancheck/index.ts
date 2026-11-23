import { declare } from "../../classes/command.ts";
import { deobfuscate } from "../../utils/text-analysis.ts";

/**
 * Wuerde die Nachricht dort per Banphrase getroffen? (aus sb-v2, Antworten von Supibots bancheck uebernommen).
 * Bewusst nur Mods+: die Antwort verraet, dass eine Phrase existiert. Die Phrase selbst wird nie genannt.
 */
export default declare({
	Name: "bancheck",
	Aliases: null,
	Cooldown: 3000,
	Description: "Checks if a message would be banphrased in a channel the bot is in. Result is not 100% guaranteed.",
	Usage: "bancheck <channel> <message>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: function bancheck (context, channelRaw, ...rest) {
		const display = context.displayName;
		if (rest.length === 0) {
			return { reply: `@${display}, no message provided!` };
		}

		const name = (channelRaw ?? "").replace(/^[#@]/, "").toLowerCase();
		const channel = sb.Channel.get(name, sb.Platform.get("twitch"));
		const text = deobfuscate(rest.join(" ").toLowerCase());
		const hit = (channel) ? sb.modules.moderation.phrases.findMatch(channel.ID, text) : sb.modules.moderation.phrases.getGlobal().find(i => sb.modules.moderation.phrases.matches(text, i));

		return {
			reply: `@${display}, ${(hit)
				? "that message is most likely going to get timed out, based on my banphrases."
				: "that message should be fine."}`
		};
	},
	Dynamic_Description: null
});
