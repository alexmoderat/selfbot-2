import type { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";
import { Filter } from "../../classes/filter.ts";

// Supibots commands/lastseen (ohne Channel-Namen - genau der Datenschutz-Punkt, wegen dem sb-v2 ein optout brauchte).
// "lastseen optout" / "lastseen optin" aus sb-v2 bleiben als Kurzform fuer Supibots "optout lastseen" / "unoptout lastseen".
export default declare({
	Name: "lastseen",
	Aliases: ["ls"],
	Cooldown: 5000,
	Description: "For a given user, this command tells you when they were last seen - based on their chat activity.",
	Usage: "lastseen <user> | lastseen optout | lastseen optin",
	Flags: ["block", "mention", "opt-out", "pipe"],
	Params: [],
	Whitelist_Response: null,
	Code: async function lastSeen (context, user) {
		const sub = user?.toLowerCase();
		if (sub === "optout" || sub === "optin") {
			const existing = Filter.getLocals("Opt-out", { user: context.user, command: this.Name, includeInactive: true })
				.find(i => i.User_Alias === context.user.ID && i.Command === this.Name && i.Channel === null && i.Platform === null && i.Invocation === null);

			if (sub === "optout") {
				if (existing?.Active) {
					return { success: false, reply: "You're already opted out from lastseen." };
				}
				else if (existing) {
					await existing.toggle();
				}
				else {
					await Filter.create({ Type: "Opt-out", User_Alias: context.user.ID, Command: this.Name, Issued_By: context.user.ID });
				}

				return { reply: "You're opted out — lastseen will no longer work for your name." };
			}

			if (!existing?.Active) {
				return { success: false, reply: "You weren't opted out." };
			}

			await existing.toggle();
			return { reply: "You're opted back in." };
		}

		if (!user) {
			const emote = await context.getBestAvailableEmote(["FeelsDankMan"], "🙂");
			return { success: false, reply: `${emote} You were last seen: right now!` };
		}

		const targetUser = await sb.User.get(user);
		if (!targetUser) {
			return { success: false, reply: "I have not seen that user before!" };
		}
		else if (targetUser.ID === context.user.ID && context.channel) {
			const emote = await context.getBestAvailableEmote(["PepeLaugh", "pepeLaugh", "LULW", "LuL"], "😆");
			return { success: false, reply: `Oh wow, look at that! You were last seen: Right now! ${emote}` };
		}
		else if (targetUser.Name === context.platform.selfName) {
			const emote = await context.getBestAvailableEmote(["monkaStare", "MrDestructoid"], "🤖");
			return { success: false, reply: `${emote} I'm always around!` };
		}

		let date: SupiDate | null | undefined = sb.modules.chatLogger.getUserLastSeen(targetUser.ID);
		if (!date) {
			date = await core.Query.getRecordset<SupiDate | undefined>(rs => rs
				.select("Last_Message_Posted AS Date")
				.from("selfbot2_data", "Message_Meta_User_Alias")
				.where("User_Alias = %n", targetUser.ID)
				.orderBy("Last_Message_Posted DESC")
				.limit(1)
				.single()
				.flat("Date")
			);

			if (!date) {
				return {
					success: true,
					reply: `I have seen this user appear, but they never showed up in chat. They were first spotted ${core.Utils.timeDelta(targetUser.Started_Using)}.`
				};
			}
		}

		const who = (context.user === targetUser) ? "You were" : "That user was";
		return { success: true, reply: `${who} last seen in chat ${core.Utils.timeDelta(date)}.` };
	},
	Dynamic_Description: null
});
