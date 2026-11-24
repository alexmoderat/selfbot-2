import { declare } from "../../classes/command.ts";
import { query as utilityQuery } from "../../utils/utility-db.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { uploadToHaste } from "../../utils/haste.ts";
import { formatReport, summarize, type SightingRow } from "../../utils/sightings.ts";

/**
 * Sichtungen aus first_message_sightings (Postgres utility_next, geteilt mit dem utility-bot): in wie vielen Channels ein Account zuerst geschrieben
 * hat, aus sb-v2. Dort lief die Abfrage ~40 s (23 Mio. Zeilen ohne Index auf user_id) - hier liegt ein Index auf
 * User_ID, deshalb ohne Lauf-Sperre und Zwischenmeldung.
 * alexmoderat, 11.10.2026: der Reply zitiert keinen Nachrichtentext mehr (der Bot haette sonst Viewbot-Domains
 * selbst im Chat wiederholt) - die vollen Texte stehen nur im Haste-Report.
 */
const MAX_ROWS = 2000;

type IvrUser = { id: string; login: string; };

/**
 * Name oder User-ID -> { id, login }. Gesperrte Accounts liefert Helix nicht mehr - die Sichtungen liegen aber nach
 * User-ID vor; IVR kennt auch gesperrte (alexmoderat, 27.10.2026: "sightings matukovich" -> not found, obwohl !user
 * die ID zeigte). Eine reine Zahl gilt als User-ID.
 */
const resolveUser = async (input: string): Promise<IvrUser | null> => {
	const byId = /^\d+$/.test(input);
	const helix = await fetchTwitchUser(input, { byId }).catch(() => null);
	if (helix) {
		return { id: helix.id, login: helix.login };
	}

	const response = await core.Got.get("IVR")<IvrUser[]>({
		url: "v2/twitch/user",
		searchParams: (byId) ? { id: input } : { login: input },
		throwHttpErrors: false
	});
	const ivr = (response.ok && Array.isArray(response.body)) ? response.body[0] : undefined;
	if (ivr) {
		return { id: String(ivr.id), login: ivr.login };
	}

	// Unbekannte ID: trotzdem im Radar-Log nachsehen
	return (byId) ? { id: input, login: input } : null;
};

const ago = (date: Date) => {
	const minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60_000));
	if (minutes < 60) {
		return `${minutes}m ago`;
	}

	const hours = Math.round(minutes / 60);
	return (hours < 48) ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
};
const day = (date: Date) => date.toISOString().slice(0, 10);

export default declare({
	Name: "sightings",
	Aliases: [],
	Cooldown: 3000,
	Description: "Where and what an account wrote as first message across the channels the bot reads.",
	Usage: "sightings <user or user ID>",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function sightings (context, userRaw) {
		const display = context.displayName;
		const login = userRaw?.replace(/^@/, "").toLowerCase();
		if (!login) {
			return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <user>` };
		}

		const user = await resolveUser(login);
		if (!user) {
			return { reply: `@${display}, user "${login}" not found.` };
		}

		// gehoert utility-next (geteilte Daten in Postgres utility_next)
		const rows = await utilityQuery<SightingRow>(
			'SELECT channel AS "Channel_Name", seen_at AS "Seen_At", normalized_text AS "Normalized_Text" FROM first_message_sightings WHERE user_id = ? ORDER BY seen_at ASC LIMIT ?',
			[user.id, MAX_ROWS + 1]
		);

		const truncated = rows.length > MAX_ROWS;
		const list = (truncated) ? rows.slice(0, MAX_ROWS) : rows;
		const summary = summarize(list);
		if (!summary) {
			return { reply: `@${display}, no sightings of ${user.login} (${user.id}) in the sighting log.` };
		}

		const url = await uploadToHaste(formatReport(user.login, user.id, list, truncated)).catch(() => null);
		return {
			reply: `@${display}, ${user.login} (${user.id}): ${summary.count}${(truncated) ? "+" : ""} sightings in ${summary.channels} channels, `
				+ `${day(summary.firstSeen)} → ${day(summary.lastSeen)} (last: #${summary.lastChannel}, ${ago(summary.lastSeen)})`
				+ `${(url) ? ` · full report: ${url}` : ""}`
		};
	},
	Dynamic_Description: null
});
