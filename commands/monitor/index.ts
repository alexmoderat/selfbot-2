import { declare } from "../../classes/command.ts";

/**
 * Manuelles Eintragen in die eigene Scammer-Ueberwachung (Ban-Log, Status MANUAL), aus sb-v2. Die Kategorie kommt
 * als --flag statt als freier Text, damit sie garantiert zum Scammer-Muster der Auswertung passt (Block 9: /api/scammer).
 * Reine Erfassung, kein Ban/Timeout.
 */
const CATEGORY_LABELS: Record<string, string> = {
	viewbot: "Viewbot Services",
	sellerbot: "SellerBot",
	followbot: "Follow-Bot",
	malware: "Malware",
	scam: "Scam",
	phishing: "Phishing",
	banevader: "Ban Evader"
};
const CATEGORY_FLAGS = Object.keys(CATEGORY_LABELS);

export default declare({
	Name: "monitor",
	Aliases: ["addmonitor", "addscammer"],
	Cooldown: 3000,
	Description: "Manually adds a user to the scammer/bot monitor.",
	Usage: `monitor <user> --<${CATEGORY_FLAGS.join("|")}> [note]`,
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function monitor (context, targetRaw, ...rest) {
		const display = context.displayName;
		const target = (targetRaw ?? "").toLowerCase().replace(/^@/, "").trim();
		const flags = new Set(rest.filter(i => /^--./.test(i)).map(i => i.slice(2).toLowerCase()));
		const note = rest.filter(i => !/^--./.test(i)).join(" ").trim();
		const category = CATEGORY_FLAGS.find(i => flags.has(i));
		if (!target || !category) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <user> --<${CATEGORY_FLAGS.join("|")}> [note]` };
		}

		// Notiz nur anhaengen, wenn sie etwas Neues sagt - sonst kam "Scam: Scam" heraus
		const categoryLabel = CATEGORY_LABELS[category];
		const label = (note && note.toLowerCase() !== categoryLabel.toLowerCase()) ? `${categoryLabel}: ${note}` : categoryLabel;
		const row = await core.Query.getRow("selfbot2_data", "Moderation_Ban_Log");
		row.setValues({
			Username: target,
			Channel_Name: context.channel?.Name ?? "",
			Channel: context.channel?.ID ?? null,
			Type: "ban",
			Reason: `${label} (Reported by ${context.user.Name})`,
			Status: "MANUAL",
			Mod_Name: context.user.Name,
			Automated: false
		});
		await row.save({ skipLoad: true });

		return { reply: `@${display}, ${target} added to the monitor: "${label}"` };
	},
	Dynamic_Description: null
});
