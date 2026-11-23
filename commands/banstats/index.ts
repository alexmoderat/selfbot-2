import type { Recordset } from "supi-core";
import { declare } from "../../classes/command.ts";

type CountRow = { Label: string; Count: number; };

/** Ban-Log-Ueberblick: Gesamt, nach Status, Top-Channels (aus sb-v2) - nur Bans dieses Bots */
export default declare({
	Name: "banstats",
	Aliases: null,
	Cooldown: 3000,
	Description: "Ban log summary: total, breakdown by status, top channels.",
	Usage: "banstats",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function banstats (context) {
		const selfName = context.platform.selfName;
		const base = <T,>(rs: Recordset<T>) => rs
			.from("selfbot2_data", "Moderation_Ban_Log")
			.where("Type = %s", "ban")
			.where("Mod_Name = %s", selfName);

		const [total, byStatus, byChannel] = await Promise.all([
			core.Query.getRecordset<number | undefined>(rs => base(rs).select("COUNT(*) AS Count").single().flat("Count")),
			core.Query.getRecordset<CountRow[]>(rs => base(rs).select("Status AS Label", "COUNT(*) AS Count").groupBy("Status").orderBy("Count DESC")),
			core.Query.getRecordset<CountRow[]>(rs => base(rs).select("Channel_Name AS Label", "COUNT(*) AS Count").groupBy("Channel_Name").orderBy("Count DESC").limit(5))
		]);

		const statusParts = byStatus.map(i => `${i.Label || "unknown"}: ${i.Count}`).join(", ");
		const channelParts = byChannel.map(i => `#${i.Label}: ${i.Count}`).join(", ");
		return {
			reply: `@${context.displayName}, Ban stats · Total: ${total ?? 0} · ${statusParts} · Top channels: ${channelParts}`
		};
	},
	Dynamic_Description: null
});
