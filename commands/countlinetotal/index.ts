import { SupiDate } from "supi-core";
import { declare } from "../../classes/command.ts";

// Supibots commands/countlinetotal: Summe der AUTO_INCREMENT-Werte aller Log-Tabellen, Rate ueber einen Redis-Stand
type HistoricLines = { timestamp: number; amount: number; };
const cacheKey = "selfbot-count-line-total-previous";

export default declare({
	Name: "countlinetotal",
	Aliases: ["clt", "totalcountline"],
	Cooldown: 120_000,
	Description: "Fetches the number of chat lines from ALL the log tables the bot uses, and the rate they are being added at.",
	Usage: "countlinetotal",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: async function countLineTotal () {
		const chatLineAmount = await core.Query.getRecordset<number | undefined>(rs => rs
			.select("SUM(AUTO_INCREMENT) AS Chat_Lines")
			.from("INFORMATION_SCHEMA", "TABLES")
			.where("TABLE_SCHEMA = %s", "selfbot2_chat_line")
			.flat("Chat_Lines")
			.single()
		);

		if (!chatLineAmount) {
			return { success: false, reply: "No chat lines are currently being logged!" };
		}

		let historyText = "";
		const history = await core.Cache.getByPrefix(cacheKey) as HistoricLines | undefined;
		if (history) {
			const days = (SupiDate.now() - history.timestamp) / 864e5;
			const linesPerHour = core.Utils.round((Number(chatLineAmount) - history.amount) / (days * 24), 0);
			historyText = ` Lines are being added at a rate of ${core.Utils.groupDigits(linesPerHour)} lines/hr.`;
		}
		else {
			await core.Cache.setByPrefix(cacheKey, { timestamp: SupiDate.now(), amount: Number(chatLineAmount) }, { expiry: 365 * 864e5 });
		}

		return { reply: `Currently logging ${core.Utils.groupDigits(Number(chatLineAmount))} lines in total across all channels.${historyText}` };
	},
	Dynamic_Description: null
});
