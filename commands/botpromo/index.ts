import { declare } from "../../classes/command.ts";

/**
 * Periodischer Werbe-Post fuer den Bot (Cron bot-promo) alle 6 h in diesem Channel an/aus, aus sb-v2
 * (ninou2, 29.09.2026: "we need exposure now"). Opt-in pro Channel wie autostatus.
 */
export default declare({
	Name: "botpromo",
	Aliases: [],
	Cooldown: 3000,
	Description: "Toggles a periodic 'you can use this bot too' message every 6h (4x per day) in this channel, linking the command list.",
	Usage: "botpromo <on|off>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function botpromo (context, subRaw) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const sub = subRaw?.toLowerCase();
		if (sub !== "on" && sub !== "off") {
			const current = await channel.getDataProperty("botpromo");
			return { reply: `@${display}, botpromo in #${channel.Name} is ${(current) ? "on" : "off"}. Usage: ${context.usedPrefix}${context.invocation} <on|off>` };
		}

		await channel.setDataProperty("botpromo", sub === "on");
		if (sub === "off") {
			await channel.setDataProperty("botpromoNext", null);
		}

		return { reply: `@${display}, botpromo for #${channel.Name} ${(sub === "on") ? "enabled" : "disabled"} — next post within 6h.` };
	},
	Dynamic_Description: null
});
