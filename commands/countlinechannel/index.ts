import { declare } from "../../classes/command.ts";

// Supibots commands/countlinechannel
export default declare({
	Name: "countlinechannel",
	Aliases: ["clc"],
	Cooldown: 60000,
	Description: "Fetches the number of chat lines in the current channel.",
	Usage: "countlinechannel",
	Flags: ["mention", "pipe", "skip-banphrase"],
	Params: [],
	Whitelist_Response: null,
	Code: async function countLineChannel (context) {
		const { channel } = context;
		if (!channel) {
			return { success: false, reply: "This command is not available in private messages!" };
		}

		const amount = await core.Query.getRecordset<number | undefined>(rs => rs
			.select("SUM(Message_Count) AS TotalCount")
			.from("selfbot2_data", "Message_Meta_User_Alias")
			.where("Channel = %n", channel.ID)
			.flat("TotalCount")
			.single()
		);

		// Gilt fuer undefined (keine Meta-Zeilen) und 0
		if (!amount) {
			return { success: false, reply: `I have not processed any messages in this channel so far, but this should change very shortly.` };
		}

		return { reply: `I have processed ${core.Utils.groupDigits(Number(amount))} messages in this channel so far.` };
	},
	Dynamic_Description: null
});
