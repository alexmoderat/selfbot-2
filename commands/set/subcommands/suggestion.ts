import type { SupiDate } from "supi-core";
import type { IdSubcommand } from "./types.ts";

type SuggestionRow = {
	User_Alias: number;
	Status: string | null;
	Priority: number | null;
	Category: string | null;
	Notes: string | null;
	Date: SupiDate;
};

export default {
	name: "suggestion",
	aliases: ["suggest", "suggestions"],
	parameter: "ID",
	description: "Marks an active suggestion created by you to be \"Dismissed by author\", therefore removing it from the list of active suggestions.",
	flags: {
		pipe: false // suggest itself isn't pipe-able
	},
	getLastID: (context) => core.Query.getRecordset<number | null>(rs => rs
		.select("ID")
		.from("selfbot2_data", "Suggestion")
		.where("User_Alias = %n", context.user.ID)
		.orderBy("ID DESC")
		.limit(1)
		.single()
		.flat("ID")
	),
	unset: async (context, ID) => {
		const row = await core.Query.getRow<SuggestionRow>("selfbot2_data", "Suggestion");
		await row.load(ID, true);
		if (!row.loaded) {
			return {
				success: false,
				reply: "ID does not exist!"
			};
		}

		if (row.values.User_Alias !== context.user.ID) {
			return {
				success: false,
				reply: "That suggestion was not created by you!"
			};
		}
		else if (!row.values.Status || row.values.Status === "New") {
			row.setValues({
				Status: "Dismissed by author",
				Priority: null,
				Category: row.values.Category ?? "Void"
			});

			await row.save({ skipLoad: true });
			return {
				reply: `Suggestion ID ${ID} has been set as "Dismissed by author".`
			};
		}
		else {
			return {
				success: false,
				reply: "You cannot unset a suggestion if it's already been processed!"
			};
		}
	}
} satisfies IdSubcommand;
