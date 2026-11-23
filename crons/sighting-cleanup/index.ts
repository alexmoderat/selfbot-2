import { defineCron } from "../../classes/cron.ts";

/**
 * Raeumt alte Erstnachricht-Sichtungen auf (stuendlich). Die Bot-Netz-Erkennung schaut nur 10 Minuten zurueck,
 * ein Tag Vorrat reicht fuer die Auswertung und haelt die Tabelle klein.
 */
export const RETENTION_HOURS = 24;

export default defineCron({
	name: "sighting-cleanup",
	expression: "7 * * * *",
	description: "Deletes first-message sightings older than 24 hours.",
	code: async () => {
		await core.Query.raw(`DELETE FROM selfbot2_data.First_Message_Sighting WHERE Seen_At < DATE_SUB(NOW(3), INTERVAL ${RETENTION_HOURS} HOUR)`);
	}
});
