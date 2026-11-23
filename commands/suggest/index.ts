import { SupiDate } from "supi-core";
import unsetSuggestionSubcommand from "../set/subcommands/suggestion.ts";
import { declare } from "../../classes/command.ts";

type Suggestion = {
	ID: number;
	User_Alias: number;
	Text: string;
	Date: SupiDate;
	Category: string | null;
	Status: string | null;
	Priority: number | null;
	Notes: string | null;
	Last_Update: SupiDate | null;
	Github_Link: string | null;
};

// Wie Supibots suggest. Nicht uebernommen: das automatische Abo fuer Status-Benachrichtigungen
// (Supibots subscribe-System fehlt hier) und der Link zur Vorschlagsliste (Website kommt mit Block 9).
export default declare({
	Name: "suggest",
	Aliases: ["suggestions"],
	Cooldown: 60000,
	Description: "Suggest something for alexmoderat. Every suggestion gets an ID. To remove one, use the unset command.",
	Usage: "suggest <text> [amend:ID]",
	// Zuschauer tippen "!suggest" (aus sb-v2); cooldown-notice, damit die 60s-Sperre nicht wie ein Fehler wirkt
	Flags: ["mention", "no-prefix", "cooldown-notice", "skip-banphrase"],
	Params: [{ name: "amend", type: "number" }],
	Whitelist_Response: null,
	Code: (async function suggest (context, ...args) {
		const prefix = sb.Command.prefix;
		if (args.length === 0 || context.invocation === "suggestions") {
			const count = await core.Query.getRecordset<number | undefined>(rs => rs
				.select("COUNT(*) AS Count")
				.from("selfbot2_data", "Suggestion")
				.where("User_Alias = %n", context.user.ID)
				.single()
				.flat("Count")
			);

			return {
				success: false,
				reply: core.Utils.tag.trim `
					No suggestion text provided!
					You have made ${count ?? 0} suggestion(s) so far.
					Use ${prefix}suggest (text) to make one.
				`,
				cooldown: 5000
			};
		}

		const text = args.join(" ");
		const row = await core.Query.getRow<Suggestion>("selfbot2_data", "Suggestion");
		if (context.params.amend) {
			await row.load(context.params.amend, true);
			if (!row.loaded) {
				return {
					success: false,
					reply: "There is no suggestion with that ID!"
				};
			}
			else if (row.values.User_Alias !== context.user.ID) {
				return {
					success: false,
					reply: "That suggestion was not made by you!"
				};
			}

			const date = new SupiDate().format("Y-m-d H:i:s");
			row.setValues({
				Text: `${row.values.Text}\n\n--- Amended on ${date} ---\n${text}`
			});

			await row.save({ skipLoad: true });

			return {
				success: true,
				reply: `Your suggestion ID ${row.values.ID} was succesfully amended.`
			};
		}

		row.setValues({
			Text: text,
			User_Alias: context.user.ID,
			Priority: 255
		});

		await row.save({ skipLoad: false });

		return {
			success: true,
			reply: `Suggestion saved, and will eventually be processed (ID ${row.values.ID}) 👍`
		};
	}),
	Dynamic_Description: (prefix) => [
		"Creates a new suggestion for alexmoderat to take a look at in the near future.",
		"These should avoid jokes, memes and such - focus instead on proper issues, bug reports, questions, ideas etc.",
		"",

		`You can remove a suggestion you've created via the <code>${prefix}unset suggestion (ID)</code> command.`,
		"",

		`<code>${prefix}suggest (text)</code>`,
		"Creates a suggestion.",
		"You will provided with a tracking ID with which you can check the suggestion's progress",
		"",

		`<code>${prefix}suggest amend:(ID) (text)</code>`,
		"Amends an existing suggestion that you've made with more text.",
		"",

		`<code>${prefix}unset ${unsetSuggestionSubcommand.name} (${unsetSuggestionSubcommand.parameter})</code>`,
		unsetSuggestionSubcommand.description
	]
});
