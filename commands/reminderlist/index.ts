import { declare } from "../../classes/command.ts";

/**
 * Listet alle offenen Reminder fuer den Aufrufer (aus sb-v2, Supibot hat dafuer nur eine Website-Seite).
 * ninou2, 23.10.2026: "is there a way to check all my reminders on the bot, like supibot have this:
 * https://supinic.com/bot/reminder/list" / "the command should be !reminderlist aka !rl" -
 * "rl" ist schon !randomline, daher "reminders".
 */
export default declare({
	Name: "reminderlist",
	Aliases: ["reminders"],
	Cooldown: 5000,
	Description: "Gives a link to your pending reminders, where you can see and remove them.",
	Usage: "reminderlist",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: async function reminderList (context) {
		const incoming = sb.Reminder.data.get(context.user.ID) ?? [];
		const outgoing = [...sb.Reminder.data.values()]
			.flat()
			.filter(i => i.User_From === context.user.ID && i.User_To !== context.user.ID);

		const count = incoming.length + outgoing.length;
		if (count === 0) {
			return { reply: "You have no pending reminders." };
		}

		// ninou2, 03.11.2026: eigene Seite mit Entfernen-Knopf statt Liste im Chat
		return { reply: `you have ${count} pending reminder${(count === 1) ? "" : "s"}, see and remove them here: https://auth.alexmoderat.eu/dashboard#reminders` };
	},
	Dynamic_Description: (prefix) => [
		"Links to the page with your pending reminders, where you can remove them.",
		"",
		`<code>${prefix}reminderlist</code>`,
		`<code>${prefix}reminders</code>`,
		`To remove one, use <code>${prefix}unset reminder (ID)</code>.`
	]
});
