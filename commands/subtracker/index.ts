import { declare } from "../../classes/command.ts";
import { query as utilityQuery } from "../../utils/utility-db.ts";

/**
 * Sub-Zaehler ueber praktisch ganz Twitch, aus sb-v2 (ninou2, 12.10.2026: "make the commands !subs"). Gezaehlt wird
 * im autojoin-bot ueber den CatQuery-Firehose in global_sub_counter (Postgres utility_next); hier nur lesen und den Anzeige-Schalter
 * "enabled" setzen (der Zaehler laeuft trotzdem weiter). Zaehlt nur vorwaerts - eine Annaeherung, kein echter Subcount.
 */
type CounterRow = { enabled: number; sub_count: number; resub_count: number; gift_count: number; };

export const formatSubtrackerTotal = (target: string, row: Pick<CounterRow, "sub_count" | "resub_count" | "gift_count"> | null) => {
	const sub = Number(row?.sub_count ?? 0);
	const resub = Number(row?.resub_count ?? 0);
	const gift = Number(row?.gift_count ?? 0);
	// ninou2, 13.10.2026: spricht den abgefragten Channel an, '"Estimated"' als Hinweis
	return `@${target} have a total of ${sub + resub + gift} subs (${sub} new, ${resub} resub, ${gift} gifted). "Estimated"`;
};

export default declare({
	Name: "subtracker",
	Aliases: ["subs"],
	Cooldown: 3000,
	Description: "Shows or toggles the sub counter (Twitch-wide, via the CatQuery firehose), for channels where Twitch's real subcount is unavailable (non-Affiliate/Partner). Takes an optional target channel to query from elsewhere.",
	Usage: "subtracker | subtracker on | subtracker off | subtracker <channel>",
	Flags: ["mod", "no-prefix"],
	Params: [],
	Whitelist_Response: null,
	Code: async function subtracker (context, arg) {
		const display = context.displayName;
		const own = context.channel?.Name ?? "";

		if (arg === "on" || arg === "off") {
			if (!own) {
				return { reply: null };
			}
			const value = arg === "on";
			// gehoert utility-next (geteilte Daten in Postgres utility_next)
			await utilityQuery("INSERT INTO global_sub_counter (channel, enabled) VALUES (?, ?) ON CONFLICT (channel) DO UPDATE SET enabled = EXCLUDED.enabled", [own, value]);
			return { reply: `@${display}, sub counter turned ${arg.toUpperCase()}.` };
		}

		const target = (arg ?? own).replace(/^[@#]+/, "").toLowerCase();
		const rows = await utilityQuery<CounterRow>("SELECT enabled, sub_count, resub_count, gift_count FROM global_sub_counter WHERE channel = ?", [target]);
		const row = rows[0] ?? null;

		const who = (target === own) ? "" : `@${target}: `;
		if (row && !row.enabled) {
			return { reply: `@${display}, ${who}sub counter is OFF.${(target === own) ? ` Turn it back on with "${context.invocation} on".` : ""}` };
		}

		return { reply: formatSubtrackerTotal(target, row) };
	},
	Dynamic_Description: null
});
