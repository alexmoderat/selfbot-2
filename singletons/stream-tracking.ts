import type { SupiDate } from "supi-core";

import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { uploadList } from "../utils/haste.ts";
import { getLastBroadcastStart, getRecentVods, getVodGameMoments, type VodInfo, type VodMoment } from "../utils/twitch-gql.ts";

// Datenschicht der Stream-Statistiken (Block 6), aus sb-v2s streamer-streak-maria, stream-hours-maria und
// streak-extra-channels-maria. Schluessel ist ueberall die User-ID, nicht der Login (alexmoderat, 29.09.2026: "if a user
// change his @, will the bot detect the new @"); Channel_Name ist nur der zuletzt bekannte Anzeigename.
// Tage/Perioden als Text in JS berechnet (UTC), damit kein Treiber/keine Session-Zeitzone sie verschiebt.
// Alles haengt an einem Objekt, damit Tests einzelne Methoden ersetzen koennen (in sb-v2 ueber require.cache).

const escape = (value: string) => `'${core.Query.escapeString(value)}'`;
const period = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
const clean = (channel: string) => channel.replace("#", "").toLowerCase();

type SecondsRow = { Total: number | string | null; };
const sum = (rows: SecondsRow[]) => Number(rows[0]?.Total ?? 0);

export const streamData = {
	/* ---------- Twitch ---------- */

	async fetchUserId (login: string): Promise<string | null> {
		return (await fetchTwitchUser(login).catch(() => null))?.id ?? null;
	},

	/** Laufende Streams: User-ID -> Startzeit (ISO) und Kategorie, je 100 IDs ein Helix-Aufruf */
	async fetchLiveStreams (ids: readonly string[]): Promise<Map<string, { startedAt: string; game: string | null; }>> {
		const result = new Map<string, { startedAt: string; game: string | null; }>();
		for (let i = 0; i < ids.length; i += 100) {
			const response = await core.Got.get("Helix")<{ data: { user_id: string; started_at: string; game_name: string; }[]; }>({
				url: "streams",
				searchParams: new URLSearchParams([...ids.slice(i, i + 100).map(id => ["user_id", id]), ["first", "100"]])
			}).catch(() => null);

			for (const stream of response?.body.data ?? []) {
				result.set(stream.user_id, { startedAt: stream.started_at, game: stream.game_name || null });
			}
		}

		return result;
	},

	async fetchRecentVods (login: string, limit: number): Promise<VodInfo[]> {
		return await getRecentVods(login, limit);
	},

	async fetchVodMoments (videoId: string): Promise<VodMoment[]> {
		return await getVodGameMoments(videoId);
	},

	async fetchLastBroadcastStart (login: string): Promise<string | null> {
		return await getLastBroadcastStart(login);
	},

	async uploadList (title: string, items: string[]): Promise<string> {
		return await uploadList(title, items);
	},

	/* ---------- Streaming-Tage / letzter Stream ---------- */

	async recordLiveToday (userId: string, channel: string, day = new Date().toISOString().slice(0, 10)) {
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Stream_Streak_Day (User_ID, Day, Channel_Name) VALUES (${escape(userId)}, '${day}', ${escape(clean(channel))})
			ON DUPLICATE KEY UPDATE Channel_Name = VALUES(Channel_Name)
		`);
	},

	/** Alle Streaming-Tage aufsteigend ('YYYY-MM-DD') */
	async getDays (userId: string): Promise<string[]> {
		return await core.Query.getRecordset<string[]>(rs => rs
			.select("Day")
			.from("selfbot2_data", "Stream_Streak_Day")
			.where("User_ID = %s", userId)
			.orderBy("Day ASC")
			.flat("Day")
		);
	},

	/** Startzeit des laufenden Streams; ein neuerer Start ueberschreibt, Last_Seen wird immer nachgezogen */
	async recordStreamStart (userId: string, channel: string, startedAtIso: string) {
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Stream_Last_Start (User_ID, Channel_Name, Started_At, Last_Seen)
			VALUES (${escape(userId)}, ${escape(clean(channel))}, ${escape(startedAtIso)}, ${escape(new Date().toISOString())})
			ON DUPLICATE KEY UPDATE Channel_Name = VALUES(Channel_Name), Last_Seen = VALUES(Last_Seen),
				Started_At = IF(VALUES(Started_At) >= Started_At, VALUES(Started_At), Started_At)
		`);
	},

	/** Einzelne Streams, getrennt von den Streamtagen (ninou2, 03.11.2026: "make [sure] that this data [does] not get confused") */
	async logStream (userId: string, channel: string, startedAtIso: string) {
		await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Stream_Log (User_ID, Started_At, Channel_Name)
			VALUES (${escape(userId)}, ${escape(startedAtIso)}, ${escape(clean(channel))})
		`);
	},

	/** prefix: "2026", "2026-11" oder leer fuer alle; first = aeltester Eintrag des Channels ueberhaupt */
	async countStreams (userId: string, prefix: string): Promise<{ count: number; first: string | null; }> {
		const [row] = await core.Query.raw(`
			SELECT SUM(Started_At LIKE ${escape(`${prefix}%`)}) AS Count, MIN(Started_At) AS First
			FROM selfbot2_data.Stream_Log WHERE User_ID = ${escape(userId)}
		`) as { Count: number | string | null; First: string | null; }[];
		return { count: Number(row?.Count ?? 0), first: row?.First ?? null };
	},

	async getLastStream (userId: string): Promise<{ start: string; seen: string | null; } | null> {
		const row = await core.Query.getRecordset<{ Started_At: string; Last_Seen: string | null; } | undefined>(rs => rs
			.select("Started_At", "Last_Seen")
			.from("selfbot2_data", "Stream_Last_Start")
			.where("User_ID = %s", userId)
			.single()
		);

		return (row) ? { start: row.Started_At, seen: row.Last_Seen ?? null } : null;
	},

	/* ---------- Extra-Channels (!streaktrack) ---------- */

	/** existed = war schon eingetragen; INSERT IGNORE statt SELECT-dann-INSERT (race-sicher, sb-v2 11.10.2026) */
	async addExtraChannel (userId: string, channel: string, addedBy: string): Promise<{ existed: boolean; addedAt: string; }> {
		const result = await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Streak_Extra_Channel (User_ID, Channel_Name, Added_By) VALUES (${escape(userId)}, ${escape(clean(channel))}, ${escape(addedBy)})
		`) as { affectedRows?: number; };
		const added = await core.Query.getRecordset<SupiDate | undefined>(rs => rs
			.select("Added")
			.from("selfbot2_data", "Streak_Extra_Channel")
			.where("User_ID = %s", userId)
			.single()
			.flat("Added")
		);

		return { existed: Number(result.affectedRows ?? 0) === 0, addedAt: new Date(Number(added?.valueOf() ?? Date.now())).toISOString() };
	},

	/** Per ID (ueberlebt Umbenennung) oder zuletzt bekanntem Namen (geloeschte Accounts) */
	async removeExtraChannel (userId: string | null, channel: string): Promise<boolean> {
		const conditions = [`Channel_Name = ${escape(clean(channel))}`];
		if (userId) {
			conditions.push(`User_ID = ${escape(userId)}`);
		}

		const result = await core.Query.raw(`DELETE FROM selfbot2_data.Streak_Extra_Channel WHERE ${conditions.join(" OR ")}`) as { affectedRows?: number; };
		return Number(result.affectedRows ?? 0) > 0;
	},

	async listExtraChannels (): Promise<{ userId: string; channel: string; addedBy: string; addedAt: string; }[]> {
		const rows = await core.Query.getRecordset<{ User_ID: string; Channel_Name: string; Added_By: string; Added: SupiDate; }[]>(rs => rs
			.select("User_ID", "Channel_Name", "Added_By", "Added")
			.from("selfbot2_data", "Streak_Extra_Channel")
			.orderBy("Channel_Name ASC")
		);

		return rows.map(i => ({ userId: i.User_ID, channel: i.Channel_Name, addedBy: i.Added_By, addedAt: new Date(Number(i.Added.valueOf())).toISOString() }));
	},

	/* ---------- Stunden ---------- */

	/** Sekunden zum laufenden Monat (UTC) addieren, dazu einmalig den tagesgenauen Tracking-Start */
	async addSeconds (userId: string, channel: string, seconds: number) {
		const now = new Date();
		const p = period(now.getUTCFullYear(), now.getUTCMonth() + 1);
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Stream_Hours_Month (User_ID, Period, Channel_Name, Seconds) VALUES (${escape(userId)}, '${p}', ${escape(clean(channel))}, ${Number(seconds)})
			ON DUPLICATE KEY UPDATE Channel_Name = VALUES(Channel_Name), Seconds = Seconds + VALUES(Seconds)
		`);
		await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Stream_Hours_First_Seen (User_ID, Channel_Name, First_Seen) VALUES (${escape(userId)}, ${escape(clean(channel))}, '${now.toISOString().slice(0, 10)}')
		`);
	},

	async getFirstSeen (userId: string): Promise<string | null> {
		return await core.Query.getRecordset<string | undefined>(rs => rs
			.select("First_Seen")
			.from("selfbot2_data", "Stream_Hours_First_Seen")
			.where("User_ID = %s", userId)
			.single()
			.flat("First_Seen")
		) ?? null;
	},

	async getYearSeconds (userId: string, year: number): Promise<number | null> {
		const total = sum(await core.Query.raw(`SELECT SUM(Seconds) AS Total FROM selfbot2_data.Stream_Hours_Month WHERE User_ID = ${escape(userId)} AND Period LIKE '${Number(year)}-%'`) as SecondsRow[]);
		return (total > 0) ? total : null;
	},

	/** Sekunden ab einem Monat (inklusive) bis heute - fuer den Durchschnitt ueber das Tage-Tracking-Fenster */
	async getSecondsSince (userId: string, sincePeriod: string): Promise<number> {
		return sum(await core.Query.raw(`SELECT SUM(Seconds) AS Total FROM selfbot2_data.Stream_Hours_Month WHERE User_ID = ${escape(userId)} AND Period >= ${escape(sincePeriod)}`) as SecondsRow[]);
	},

	async getMonthSeconds (userId: string, year: number, month: number): Promise<number | null> {
		const value = await core.Query.getRecordset<number | undefined>(rs => rs
			.select("Seconds")
			.from("selfbot2_data", "Stream_Hours_Month")
			.where("User_ID = %s", userId)
			.where("Period = %s", period(year, month))
			.single()
			.flat("Seconds")
		);

		return (value === undefined) ? null : Number(value);
	},

	async getAllTimeSeconds (userId: string): Promise<number | null> {
		const total = sum(await core.Query.raw(`SELECT SUM(Seconds) AS Total FROM selfbot2_data.Stream_Hours_Month WHERE User_ID = ${escape(userId)}`) as SecondsRow[]);
		return (total > 0) ? total : null;
	},

	async getAllYears (userId: string): Promise<{ year: number; seconds: number; }[]> {
		const rows = await core.Query.raw(`
			SELECT LEFT(Period, 4) AS Year, SUM(Seconds) AS Total FROM selfbot2_data.Stream_Hours_Month
			WHERE User_ID = ${escape(userId)} GROUP BY LEFT(Period, 4) ORDER BY Year ASC
		`) as { Year: string; Total: number | string; }[];
		return rows.map(i => ({ year: Number(i.Year), seconds: Number(i.Total) }));
	},

	async getMonthlyBreakdown (userId: string, year: number): Promise<{ month: number; seconds: number; }[]> {
		const rows = await core.Query.getRecordset<{ Period: string; Seconds: number; }[]>(rs => rs
			.select("Period", "Seconds")
			.from("selfbot2_data", "Stream_Hours_Month")
			.where("User_ID = %s", userId)
			.where("Period LIKE %s", `${year}-%`)
			.orderBy("Period ASC")
		);

		return rows.map(i => ({ month: Number(i.Period.split("-")[1]), seconds: Number(i.Seconds) }));
	},

	/** Jeder Channel mit Stunden-Daten (zuletzt bekannter Name), alphabetisch - fuer !streamertrack */
	async getTrackedChannels (): Promise<string[]> {
		const rows = await core.Query.raw("SELECT MIN(Channel_Name) AS Channel FROM selfbot2_data.Stream_Hours_Month GROUP BY User_ID") as { Channel: string; }[];
		return rows.map(i => i.Channel).sort((a, b) => a.localeCompare(b));
	},

	/* ---------- Stunden nach Kategorie ---------- */

	async addCategorySeconds (userId: string, channel: string, category: string, seconds: number) {
		const now = new Date();
		const p = period(now.getUTCFullYear(), now.getUTCMonth() + 1);
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Category_Hours_Month (User_ID, Period, Category, Channel_Name, Seconds)
			VALUES (${escape(userId)}, '${p}', ${escape(category)}, ${escape(clean(channel))}, ${Number(seconds)})
			ON DUPLICATE KEY UPDATE Channel_Name = VALUES(Channel_Name), Seconds = Seconds + VALUES(Seconds)
		`);
		await core.Query.raw(`
			INSERT IGNORE INTO selfbot2_data.Category_Hours_First_Seen (User_ID, Channel_Name, First_Seen) VALUES (${escape(userId)}, ${escape(clean(channel))}, '${now.toISOString().slice(0, 10)}')
		`);
		// ninou2, 03.11.2026: "know the exact date day 1st playing a category and when last played" - neue Kategorien
		// bekommen beide Tage; bestehende haben schon eine Zeile mit First_Day NULL, dort wird nur Last_Day exakt
		await core.Query.raw(`
			INSERT INTO selfbot2_data.Category_Day_Range (User_ID, Category, First_Day, Last_Day)
			VALUES (${escape(userId)}, ${escape(category)}, '${now.toISOString().slice(0, 10)}', '${now.toISOString().slice(0, 10)}')
			ON DUPLICATE KEY UPDATE Last_Day = VALUES(Last_Day)
		`);
	},

	async getCategoryFirstSeen (userId: string): Promise<string | null> {
		return await core.Query.getRecordset<string | undefined>(rs => rs
			.select("First_Seen")
			.from("selfbot2_data", "Category_Hours_First_Seen")
			.where("User_ID = %s", userId)
			.single()
			.flat("First_Seen")
		) ?? null;
	},

	async getCategoryYearBreakdown (userId: string, year: number): Promise<{ category: string; seconds: number; }[]> {
		const rows = await core.Query.raw(`
			SELECT Category, SUM(Seconds) AS Total FROM selfbot2_data.Category_Hours_Month
			WHERE User_ID = ${escape(userId)} AND Period LIKE '${Number(year)}-%' GROUP BY Category ORDER BY Total DESC
		`) as { Category: string; Total: number | string; }[];
		return rows.map(i => ({ category: i.Category, seconds: Number(i.Total) }));
	},

	async getCategoryMonthBreakdown (userId: string, year: number, month: number): Promise<{ category: string; seconds: number; }[]> {
		const rows = await core.Query.getRecordset<{ Category: string; Seconds: number; }[]>(rs => rs
			.select("Category", "Seconds")
			.from("selfbot2_data", "Category_Hours_Month")
			.where("User_ID = %s", userId)
			.where("Period = %s", period(year, month))
			.orderBy("Seconds DESC")
		);

		return rows.map(i => ({ category: i.Category, seconds: Number(i.Seconds) }));
	},

	async getCategoryAllTimeBreakdown (userId: string): Promise<{ category: string; seconds: number; firstPeriod: string; lastPeriod: string; firstDay: string | null; lastDay: string | null; }[]> {
		const rows = await core.Query.raw(`
			SELECT h.Category, SUM(h.Seconds) AS Total, MIN(h.Period) AS First_Period, MAX(h.Period) AS Last_Period,
				DATE_FORMAT(MIN(r.First_Day), '%Y-%m-%d') AS First_Day, DATE_FORMAT(MAX(r.Last_Day), '%Y-%m-%d') AS Last_Day
			FROM selfbot2_data.Category_Hours_Month h
			LEFT JOIN selfbot2_data.Category_Day_Range r ON r.User_ID = h.User_ID AND r.Category = h.Category
			WHERE h.User_ID = ${escape(userId)} GROUP BY h.Category ORDER BY Total DESC
		`) as { Category: string; Total: number | string; First_Period: string; Last_Period: string; First_Day: string | null; Last_Day: string | null; }[];
		return rows.map(i => ({ category: i.Category, seconds: Number(i.Total), firstPeriod: i.First_Period, lastPeriod: i.Last_Period, firstDay: i.First_Day, lastDay: i.Last_Day }));
	},

	/** Jahre mit Kategorie-Daten, neueste zuerst */
	async getCategoryYears (userId: string): Promise<number[]> {
		const rows = await core.Query.raw(`
			SELECT DISTINCT LEFT(Period, 4) AS Year FROM selfbot2_data.Category_Hours_Month WHERE User_ID = ${escape(userId)} ORDER BY Year DESC
		`) as { Year: string; }[];
		return rows.map(i => Number(i.Year));
	},

	/** Fruehester Kategorie-Monat - kann per Backfill vor dem tagesgenauen Tracking-Start liegen */
	async getCategoryEarliestPeriod (userId: string): Promise<string | null> {
		const rows = await core.Query.raw(`SELECT MIN(Period) AS P FROM selfbot2_data.Category_Hours_Month WHERE User_ID = ${escape(userId)}`) as { P: string | null; }[];
		return rows[0]?.P ?? null;
	}
};
