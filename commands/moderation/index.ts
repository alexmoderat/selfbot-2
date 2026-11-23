import { declare } from "../../classes/command.ts";
import { answerNthBotBan, formatBotbansText, getAutobanCounts } from "../../singletons/moderation.ts";

/**
 * Auto-Ban-Zahlen eines Channels plus zwei Schalter (aus sb-v2):
 *   moderation / autobans / botbans   Zahlen ausgeben
 *   botbanstext <text|reset>          Vorlage fuer die Ausgabe ({username} {channel} {count} {global})
 *   banannounce on|off                automatische Meldung nach jedem Auto-Ban
 * sb-v2 schickte die Zahlen als /me - ueber Helix gibt es kein /me, daher als normale Nachricht.
 */
const DEFAULT_TEMPLATE = "@{username} Auto-Bans in #{channel}: {count} · Global: {global}.";

export default declare({
	Name: "moderation",
	// bb: ninou2, 28.10.2026 ("the !botbans should be also !bb")
	Aliases: ["autobans", "botbans", "bb", "botbanstext", "banannounce"],
	Cooldown: 3000,
	Description: "Channel auto-ban counts; set the message template and the automatic announcement.",
	Usage: "moderation | botbans [number] | botbans global [number] | botbanstext <text|reset> | banannounce <on|off>",
	// !autobans und !botbans liefen schon immer ohne Prefix
	Flags: ["mod", "no-prefix", "confirm"],
	Params: [],
	Whitelist_Response: null,
	Code: async function moderation (context, ...args) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		if (context.invocation === "botbanstext") {
			const text = args.join(" ").trim();
			if (!text) {
				const current = await channel.getDataProperty("botbansText");
				return { reply: `@${display}, Current template: ${current || DEFAULT_TEMPLATE}` };
			}
			else if (text === "reset") {
				await channel.setDataProperty("botbansText", null);
				return { reply: `@${display}, botbans text reset.` };
			}

			await channel.setDataProperty("botbansText", text);
			return { reply: `@${display}, botbans text updated.` };
		}

		if (context.invocation === "banannounce") {
			const state = args[0]?.toLowerCase();
			if (state !== "on" && state !== "off") {
				const current = await channel.getDataProperty("autobanAnnounce");
				return { reply: `@${display}, Auto-ban announcements in #${channel.Name}: ${(current) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off>` };
			}

			await channel.setDataProperty("autobanAnnounce", state === "on");
			return { reply: `@${display}, Auto-ban announcements in #${channel.Name} ${(state === "on") ? "enabled" : "disabled"}.` };
		}

		// "!bb 5" / "!bb global 366": Abkuerzung fuer !whenbotbans (alexmoderat, 28.10.2026: beide Aliase)
		const nth = await answerNthBotBan(args, channel.Name, display);
		if (nth) {
			return { reply: nth };
		}

		const counts = await getAutobanCounts(channel.Name);
		const template = await channel.getDataProperty("botbansText");
		return {
			reply: formatBotbansText(template, { username: context.user.Name, channel: channel.Name, count: counts.channel, global: counts.global })
		};
	},
	Dynamic_Description: null
});
