import { declare } from "../../classes/command.ts";
import { buildReport } from "../../utils/banphrase-stats.ts";
import { uploadToHaste } from "../../utils/haste.ts";

/** Auswertung der globalen Banphrases als Haste-Link: Treffer, ungenutzte, Alter (aus sb-v2) */
export default declare({
	Name: "bpstats",
	Aliases: ["banphrasestats"],
	Cooldown: 3000,
	Description: "Stats for the global ban phrases as a hastebin link: top hits, phrases without hits, age. days:N only lists unused phrases at least N days old.",
	Usage: "bpstats [days:90]",
	Flags: ["owner"],
	Params: [{ name: "days", type: "number" }],
	Whitelist_Response: null,
	Code: async function bpstats (context) {
		const display = context.displayName;
		const days = context.params.days ?? 0;
		if (!Number.isFinite(days) || days < 0) {
			return { reply: `@${display}, days must be a number ≥ 0.` };
		}

		const list = sb.modules.moderation.phrases.getGlobal();
		if (list.length === 0) {
			return { reply: `@${display}, no global ban phrases configured.` };
		}

		const triggers = await sb.modules.moderation.phrases.getHitStats();
		const statPhrases = list.map(i => ({
			phrase: i.Phrase,
			name: i.Name,
			is_regex: i.Is_Regex,
			created_at: new Date(i.Created.valueOf()),
			uuid: i.UUID
		}));

		const { text, summary } = buildReport(statPhrases, triggers, Date.now(), days);
		const url = await uploadToHaste(text);
		return {
			reply: `@${display}, ${summary.total} phrases · ${summary.triggers} matches · ${summary.withHits} with hits · ${summary.unused} without${(days) ? ` (${summary.shown} older than ${days}d)` : ""} · +${summary.otherTriggers} from presets/channels: ${url}`
		};
	},
	Dynamic_Description: null
});
