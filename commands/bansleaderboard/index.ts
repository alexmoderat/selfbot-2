import { declare } from "../../classes/command.ts";
import { uploadToHaste } from "../../utils/haste.ts";

/** Top-Channels nach Auto-Bans dieses Bots, als Haste-JSON (aus sb-v2) */
export default declare({
	Name: "bansleaderboard",
	Aliases: ["banleaderboard", "topbans"],
	Cooldown: 3000,
	Description: "Top channels by auto-ban count.",
	Usage: "bansleaderboard [top:N, default 25]",
	Flags: [],
	Params: [{ name: "top", type: "number" }],
	Whitelist_Response: null,
	Code: async function bansleaderboard (context) {
		const display = context.displayName;
		const requested = context.params.top;
		const limit = (requested !== undefined && Number.isFinite(requested)) ? Math.min(Math.max(Math.trunc(requested), 1), 100) : 25;

		const rows = await core.Query.getRecordset<{ Channel_Name: string; Count: number; }[]>(rs => rs
			.select("Channel_Name", "COUNT(*) AS Count")
			.from("selfbot2_data", "Moderation_Ban_Log")
			.where("Automated = %b", true)
			.where("Mod_Name = %s", context.platform.selfName)
			.groupBy("Channel_Name")
			.orderBy("Count DESC")
			.limit(limit)
		);

		if (rows.length === 0) {
			return { reply: `@${display}, No auto-bans recorded yet.` };
		}

		const json = rows.map((i, index) => ({ rank: index + 1, channel: i.Channel_Name, bans: Number(i.Count) }));
		const url = await uploadToHaste(JSON.stringify(json, null, 2));
		return { reply: `@${display}, Top ${rows.length} channels by auto-bans: ${url}` };
	},
	Dynamic_Description: null
});
