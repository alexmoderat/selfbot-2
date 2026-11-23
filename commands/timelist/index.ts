import { declare } from "../../classes/command.ts";
import { uploadToOwnHaste } from "../../utils/haste.ts";
import { formatCountryList, formatTimezoneList } from "../../utils/timezones.ts";

/** Alle Zeitzonen-Abkuerzungen fuer !time und !uts als Link (ninou2, 03.11.2026: "a new command that show [the] zone names", "!timelist", "add by countries too") */
export default declare({
	Name: "timelist",
	Aliases: [],
	Cooldown: 10000,
	Description: "Gives a link to the list of all timezone names and countries you can use with the time and usertimezoneset commands.",
	Usage: "timelist",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: async function timelist () {
		const zones = formatTimezoneList();
		const countries = formatCountryList();
		const link = await uploadToOwnHaste(`Timezones (${zones.length} total)\n${"=".repeat(40)}\n${zones.join("\n")}\n\nCountries (${countries.length} total)\n${"=".repeat(40)}\n${countries.join("\n")}`);
		return { reply: `${zones.length} timezones and ${countries.length} countries: ${link} You can also use offsets like UTC+1.` };
	},
	Dynamic_Description: null
});
