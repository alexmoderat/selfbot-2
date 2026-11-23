import { declare } from "../../classes/command.ts";

/** An-/Abmeldung fuer Raid-Event-Pings (Modul raid-notifier), aus sb-v2s raidnotify */
export default declare({
	Name: "subraid",
	Aliases: ["unsubraid"],
	Cooldown: 3000,
	Description: "Subscribe to or unsubscribe from raid notifications.",
	Usage: "!subraid | !unsubraid",
	Flags: ["no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function subRaid (context) {
		const display = context.displayName;
		const channel = context.channel;
		if (!channel) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		if (context.invocation === "unsubraid") {
			const result = await core.Query.raw(`DELETE FROM selfbot2_data.Raid_Subscriber WHERE Channel = ${channel.ID} AND User_Alias = ${context.user.ID}`) as { affectedRows: number; };
			return {
				reply: (result.affectedRows > 0)
					? `@${display}, ✅ You have been unsubscribed from raid notifications.`
					: `@${display}, You were not subscribed.`
			};
		}

		await core.Query.raw(`INSERT IGNORE INTO selfbot2_data.Raid_Subscriber (Channel, User_Alias) VALUES (${channel.ID}, ${context.user.ID})`);
		return { reply: `@${display}, ✅ You will be notified when a raid starts. Type !unsubraid to unsubscribe.` };
	},
	Dynamic_Description: null
});
