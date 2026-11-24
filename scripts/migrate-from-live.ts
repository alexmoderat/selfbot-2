// Uebernimmt die Daten des Live-Bots (Postgres, Datenbank selfbot_next) in die MariaDB-Schemas selfbot2_core/selfbot2_data.
// Nur lesend auf der Postgres-Seite. Standard ist ein Probelauf (zaehlt, prueft Spalten, schreibt nichts).
//
//   node --env-file=.env scripts/migrate-from-live.ts [--apply] [--mode inactive|read|keep] [--reset] [--only tabelle,...]
//        [--pg-config /root/selfbot-next/config.json]
//
// --mode      Channel-Mode im Neubau. inactive (Standard): importiert, aber nicht gejoint - sonst moderieren zwei Bots in denselben
//             Channels doppelt. read: nur mitlesen. keep: Modes des Live-Bots uebernehmen (erst beim Umstieg, wenn der alte Bot aus ist;
//             ein erneuter Lauf aktualisiert die Modes bereits importierter Channels).
// --since     nur Zeilen ab dieser Zeit fuer die grossen Tabellen (Watch-Streak, Watchtime, Chat-Meta, Ban-Log); mit --reset werden die
//             uebrigen Tabellen komplett neu aufgebaut, die grossen bleiben und bekommen das Delta (Umstieg in wenigen Minuten)
// --reset     leert vor dem Import die Zieltabellen (nur selfbot2_*, Testdaten gehen verloren). Ohne --reset werden nicht leere
//             Zieltabellen uebersprungen, damit eigene IDs nicht mit denen des Live-Bots kollidieren.
// Nicht uebernommen: Chat-Zeilen, Joiner-Nachrichten, Tokens/Sessions, Fehler-Log, Befehls-Log.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { Query } from "supi-core";

import { channelDataSchema, userDataSchema } from "../classes/custom-data-properties.ts";
import { dataEntries, importedMode, loggingSet, pgColumnOf, sqlValue, type ColumnInfo, type ModeOption } from "../utils/migration.ts";

type Schema = "selfbot2_core" | "selfbot2_data";
type Row = Record<string, unknown>;
type Spec = {
	pg: string;
	target: string;
	schema: Schema;
	/** Zielspalte -> Postgres-Spalte, wenn der Name nicht dem Muster folgt */
	overrides?: Record<string, string>;
	/** Zielspalte -> fester Wert */
	constants?: Record<string, unknown>;
	/** Zielspalten ohne Spalte in der Quelle, die die Transformation fuellt */
	extraColumns?: string[];
	/** Zeitspalte der Quelle fuer --since (Delta); fehlt sie, laeuft die Tabelle immer komplett */
	deltaColumn?: string;
	/** true = bei vorhandenem Schluessel alle Spalten aktualisieren (fuer wiederholte Laeufe ohne --reset) */
	refresh?: boolean;
	/** true = auch in eine nicht leere Zieltabelle anhaengen (Quelle und Ziel ueberschneiden sich nicht, z. B. Protokolle mit eigener ID) */
	append?: boolean;
	/** Zielspalten, die bei vorhandenem Schluessel aktualisiert werden (sonst INSERT IGNORE) */
	update?: string[];
	/** Zeile vor dem Schreiben anpassen; null = ueberspringen */
	transform?: (row: Row) => Row | null;
	/** Zusatzzeilen (data-JSON) in eine zweite Tabelle */
	expand?: { table: string; schema: Schema; keyColumn: string; idOf: (row: Row) => unknown; data: (row: Row) => unknown; types: Record<string, string>; };
};

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => { const i = args.indexOf(`--${name}`); return (i >= 0) ? args[i + 1] : undefined; };
const apply = flag("apply");
const reset = flag("reset");
const modeOption = (option("mode") ?? "inactive") as ModeOption;
const only = option("only")?.split(",").map(i => i.trim().toLowerCase());
// --since <ISO-Zeit>: bei grossen, laufend wachsenden Tabellen nur Zeilen ab dann (Delta fuer den Umstieg); die uebrigen laufen komplett
const since = (option("since")) ? new Date(option("since") as string) : null;
if (since && Number.isNaN(since.getTime())) {
	throw new Error("--since braucht eine Zeit wie 2026-11-23T19:00:00Z");
}
const BATCH = 2000;

const SPECS: Spec[] = [
	{
		pg: "channels", target: "Channel", schema: "selfbot2_core", update: ["Name", "Specific_ID", "Mode", "Description", "Links_Allowed", "Logging"],
		overrides: { Specific_ID: "twitchId" }, constants: { Platform: 1 },
		transform: row => ({ ...row, mode: importedMode(row.mode as string, modeOption), logging: loggingSet(row.logging) }),
		expand: { table: "Channel_Data", schema: "selfbot2_core", keyColumn: "Channel", idOf: r => r._id, data: r => r.data, types: channelDataSchema }
	},
	{
		pg: "users", target: "User_Alias", schema: "selfbot2_core", update: ["Name", "Twitch_ID"],
		overrides: { Twitch_ID: "twitchId", Started_Using: "startedUsing" },
		expand: { table: "User_Alias_Data", schema: "selfbot2_core", keyColumn: "User_Alias", idOf: r => r._id, data: r => r.data, types: userDataSchema }
	},
	{ pg: "channelChatModules", target: "Channel_Chat_Module", schema: "selfbot2_core", overrides: { Channel: "channelId", Chat_Module: "module", Specific_Arguments: "args" } },
	{ pg: "messageMetaUserAlias", target: "Message_Meta_User_Alias", schema: "selfbot2_data", deltaColumn: "lastMessagePosted", refresh: true },
	{ pg: "channelTimer", target: "Channel_Timer", schema: "selfbot2_data", extraColumns: ["UUID"], transform: row => ({ ...row, uuid: randomUUID() }) },
	{ pg: "notifyLive", target: "Notify_Live", schema: "selfbot2_data" },
	{ pg: "notifyBan", target: "Notify_Ban", schema: "selfbot2_data" },
	{ pg: "notifyStreamState", target: "Notify_Stream_State", schema: "selfbot2_data" },
	{ pg: "notifyGameChange", target: "Notify_Game_Change", schema: "selfbot2_data" },
	{ pg: "titleNotify", target: "Title_Notify", schema: "selfbot2_data", overrides: { User_Alias: "userAlias" } },
	{ pg: "titleNotifyOptout", target: "Title_Notify_Optout", schema: "selfbot2_data" },
	{ pg: "spamDomains", target: "Spam_Domain", schema: "selfbot2_data", overrides: { Domain: "_id" } },
	{ pg: "userToken", target: "User_Token", schema: "selfbot2_data" },
	{ pg: "commandExecutions", target: "Command_Execution", schema: "selfbot2_core", overrides: { User_Alias: "userId", Channel: "channelId" }, constants: { Platform: 1 }, append: true, transform: row => ({ ...row, _id: null }) },
	{ pg: "streamGameChange", target: "Stream_Game_Change", schema: "selfbot2_data" },
	{ pg: "streamHashLog", target: "Stream_Hash_Log", schema: "selfbot2_data" },
	{ pg: "justlogExtra", target: "Justlog_Extra", schema: "selfbot2_data" },
	{ pg: "webLogin", target: "Web_Login", schema: "selfbot2_data" },
	{ pg: "webSession", target: "Web_Session", schema: "selfbot2_data", append: true },
	{ pg: "watchlist", target: "Watchlist", schema: "selfbot2_data" },
	{ pg: "watchAlert", target: "Watch_Alert", schema: "selfbot2_data" },
	{ pg: "tweetNotify", target: "Tweet_Notify", schema: "selfbot2_data" },
	{ pg: "afks", target: "AFK", schema: "selfbot2_core", overrides: { User_Alias: "userId", Interrupted_ID: "interruptedId" } },
	{ pg: "filters", target: "Filter", schema: "selfbot2_core", overrides: { User_Alias: "userId", Channel: "channelId" }, constants: { Platform: 1 } },
	{ pg: "reminderHistory", target: "Reminder_History", schema: "selfbot2_core", overrides: { Channel: "channelId" }, constants: { Platform: 1 } },
	{ pg: "moderationPreset", target: "Moderation_Preset", schema: "selfbot2_data" },
	{ pg: "moderationPhrase", target: "Moderation_Phrase", schema: "selfbot2_data" },
	{ pg: "moderationPresetChannel", target: "Moderation_Preset_Channel", schema: "selfbot2_data" },
	{ pg: "moderationPhraseHit", target: "Moderation_Phrase_Hit", schema: "selfbot2_data" },
	{ pg: "moderationBanLog", target: "Moderation_Ban_Log", schema: "selfbot2_data", deltaColumn: "created", refresh: true },
	{ pg: "autobanLog", target: "Autoban_Log", schema: "selfbot2_data" },
	{ pg: "customCommand", target: "Custom_Command", schema: "selfbot2_data" },
	{ pg: "triggerCommand", target: "Trigger_Command", schema: "selfbot2_data" },
	{ pg: "raidSubscriber", target: "Raid_Subscriber", schema: "selfbot2_data" },
	{ pg: "raidReceived", target: "Raid_Received", schema: "selfbot2_data" },
	{ pg: "streamStreakDay", target: "Stream_Streak_Day", schema: "selfbot2_data" },
	{ pg: "streamLastStart", target: "Stream_Last_Start", schema: "selfbot2_data" },
	{ pg: "streamLog", target: "Stream_Log", schema: "selfbot2_data" },
	{ pg: "streakExtraChannel", target: "Streak_Extra_Channel", schema: "selfbot2_data" },
	{ pg: "streamHoursMonth", target: "Stream_Hours_Month", schema: "selfbot2_data" },
	{ pg: "streamHoursFirstSeen", target: "Stream_Hours_First_Seen", schema: "selfbot2_data" },
	{ pg: "categoryHoursMonth", target: "Category_Hours_Month", schema: "selfbot2_data" },
	{ pg: "categoryHoursFirstSeen", target: "Category_Hours_First_Seen", schema: "selfbot2_data" },
	{ pg: "categoryDayRange", target: "Category_Day_Range", schema: "selfbot2_data" },
	{ pg: "peakViewers", target: "Peak_Viewers", schema: "selfbot2_data" },
	{ pg: "botRecord", target: "Bot_Record", schema: "selfbot2_data" },
	{ pg: "watchStreak", target: "Watch_Streak", schema: "selfbot2_data", deltaColumn: "seenAt", refresh: true },
	{ pg: "watchtime", target: "Watchtime", schema: "selfbot2_data", deltaColumn: "lastSeen", refresh: true }
];

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}

const pgConfigPath = option("pg-config") ?? "/root/selfbot-next/config.json";
const { postgres: pgConfig } = JSON.parse(readFileSync(pgConfigPath, "utf8")) as { postgres: { host: string; port: number; user: string; password: string; database: string; }; };

const maria = new Query({ user: MARIA_USER, password: MARIA_PASSWORD, host: MARIA_HOST, connectionLimit: 1 });
const client = new pg.Client({ host: pgConfig.host, port: pgConfig.port, user: pgConfig.user, password: pgConfig.password, database: pgConfig.database });
await client.connect();
pg.types.setTypeParser(20, (value: string) => value);

const escape = (text: string) => maria.escapeString(text);
const mariaColumns = async (schema: string, table: string): Promise<ColumnInfo[]> => (await maria.raw(
	`SELECT COLUMN_NAME AS name, DATA_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '${schema}' AND TABLE_NAME = '${table}' ORDER BY ORDINAL_POSITION`
) as ColumnInfo[]);
const pgColumns = async (table: string) => (await client.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [table])).rows.map(i => i.column_name as string);
const mariaCount = async (schema: string, table: string) => Number(((await maria.raw(`SELECT COUNT(*) AS n FROM \`${schema}\`.\`${table}\``)) as { n: number | bigint; }[])[0].n);
const pgCount = async (table: string) => Number((await client.query(`select count(*) n from "${table}"`)).rows[0].n);

console.log(`${(apply) ? "SCHARF" : "Probelauf"}: ${pgConfig.database}@${pgConfig.host} -> selfbot2_*  (Channel-Mode: ${modeOption}${(reset) ? ", --reset" : ""})`);
const specs = SPECS.filter(i => !only || only.includes(i.target.toLowerCase()) || only.includes(i.pg.toLowerCase()));

if (apply && reset) {
	// Mit --since bleiben die grossen Tabellen (deltaColumn) unberuehrt - sie bekommen nur das Delta
	// Channel und User_Alias werden nicht geleert, sondern aktualisiert (update): ein DELETE wuerde ueber die Fremdschluessel auch
	// Watchtime, Chat-Meta und alles andere mit ON DELETE CASCADE mitreissen
	for (const spec of [...specs].reverse().filter(i => !i.update && !(since && i.deltaColumn))) {
		await maria.raw(`DELETE FROM \`${spec.schema}\`.\`${spec.target}\``);
		if (spec.expand) {
			await maria.raw(`DELETE FROM \`${spec.expand.schema}\`.\`${spec.expand.table}\``);
		}
	}
	console.log("Zieltabellen geleert.");
}

for (const spec of specs) {
	const [columns, source, existing, pgCols] = await Promise.all([mariaColumns(spec.schema, spec.target), pgCount(spec.pg).catch(() => -1), mariaCount(spec.schema, spec.target).catch(() => -1), pgColumns(spec.pg)]);
	if (columns.length === 0 || source < 0) {
		console.log(`- ${spec.target}: uebersprungen (${(columns.length === 0) ? "Zieltabelle fehlt" : "Quelltabelle fehlt"})`);
		continue;
	}

	const pgOf = (column: string) => spec.overrides?.[column] ?? pgColumnOf(column);
	const mapped = columns.filter(c => (spec.constants && c.name in spec.constants) || spec.extraColumns?.includes(c.name) || pgCols.includes(pgOf(c.name)));
	const missing = columns.filter(c => !mapped.includes(c)).map(c => c.name);
	const unused = pgCols.filter(c => !columns.some(t => pgOf(t.name) === c) && c !== "_id");
	console.log(`- ${spec.target}: Quelle ${source}, Ziel ${existing}, Spalten ${mapped.length}/${columns.length}${(missing.length) ? `, ohne Quelle: ${missing.join(",")}` : ""}${(unused.length) ? `, ungenutzt: ${unused.join(",")}` : ""}`);
	if (!apply) {
		if (spec.expand) {
			// Probelauf: welche Daten-Eigenschaften wuerden verworfen (unbekannt oder falscher Typ)?
			const skipped = new Map<string, number>();
			let kept = 0;
			for (const row of (await client.query(`select _id, data from "${spec.pg}"`)).rows as Row[]) {
				const result = dataEntries(row.data, spec.expand.types);
				kept += result.entries.length;
				result.skipped.forEach(i => skipped.set(i, (skipped.get(i) ?? 0) + 1));
			}
			console.log(`  ${spec.expand.table}: ${kept} Eintraege, verworfen: ${(skipped.size) ? [...skipped].map(([k, v]) => `${k} x${v}`).join(", ") : "keine"}`);
		}
		continue;
	}
	else if (existing > 0 && !spec.update && !spec.refresh && !spec.append && !reset) {
		console.log("  uebersprungen: Zieltabelle nicht leer (--reset zum Leeren)");
		continue;
	}

	const names = mapped.map(c => `\`${c.name}\``).join(", ");
	const updateColumns = spec.update ?? ((spec.refresh) ? mapped.map(c => c.name) : []);
	const updateSql = (updateColumns.length > 0) ? ` ON DUPLICATE KEY UPDATE ${updateColumns.map(c => `\`${c}\` = VALUES(\`${c}\`)`).join(", ")}` : "";
	const started = Date.now();
	const deltaSql = (since && spec.deltaColumn) ? ` and "${spec.deltaColumn}" >= '${since.toISOString()}'` : "";
	let last: string | null = null;
	let written = 0;
	const skippedProps = new Set<string>();
	for (;;) {
		const result: { rows: Row[]; } = (last === null)
			? await client.query(`select * from "${spec.pg}" where true${deltaSql} order by _id limit ${BATCH}`)
			: await client.query(`select * from "${spec.pg}" where _id > $1${deltaSql} order by _id limit ${BATCH}`, [last]);
		if (result.rows.length === 0) {
			break;
		}

		last = String(result.rows.at(-1)?._id);
		const lines: string[] = [];
		const extra: string[] = [];
		for (const raw of result.rows) {
			const row = (spec.transform) ? spec.transform(raw) : raw;
			if (!row) {
				continue;
			}

			lines.push(`(${mapped.map(c => sqlValue((spec.constants && c.name in spec.constants) ? spec.constants[c.name] : row[pgOf(c.name)], c, escape)).join(", ")})`);
			if (spec.expand) {
				const { entries, skipped } = dataEntries(spec.expand.data(raw), spec.expand.types);
				skipped.forEach(i => skippedProps.add(i.split(" ")[0]));
				const id = Number(spec.expand.idOf(raw));
				extra.push(...entries.map(e => `(${id}, '${escape(e.property)}', '${escape(e.value)}')`));
			}
		}

		if (lines.length > 0) {
			await maria.raw(`INSERT ${(spec.update) ? "" : "IGNORE "}INTO \`${spec.schema}\`.\`${spec.target}\` (${names}) VALUES ${lines.join(",\n")}${updateSql}`);
			written += lines.length;
		}
		if (spec.expand && extra.length > 0) {
			await maria.raw(`INSERT INTO \`${spec.expand.schema}\`.\`${spec.expand.table}\` (\`${spec.expand.keyColumn}\`, \`Property\`, \`Value\`) VALUES ${extra.join(",\n")} ON DUPLICATE KEY UPDATE \`Value\` = VALUES(\`Value\`)`);
		}
	}

	const after = await mariaCount(spec.schema, spec.target);
	console.log(`  geschrieben: ${written} in ${((Date.now() - started) / 1000).toFixed(1)} s${(deltaSql) ? ` (Delta ab ${since?.toISOString()})` : ""}, Ziel jetzt ${after}${(after < source && !spec.update && !spec.refresh && !deltaSql) ? `  (Achtung: ${source - after} Zeilen fehlen, z. B. durch Fremdschluessel)` : ""}${(skippedProps.size) ? `; Daten-Eigenschaften ohne Ziel: ${[...skippedProps].join(", ")}` : ""}`);
}

// Treffer je Phrase aus dem Trefferprotokoll nachrechnen (Trigger_Count gibt es im Live-Bot nicht)
if (apply && specs.some(i => i.target === "Moderation_Phrase" || i.target === "Moderation_Phrase_Hit")) {
	await maria.raw("UPDATE selfbot2_data.Moderation_Phrase p SET Trigger_Count = (SELECT COUNT(*) FROM selfbot2_data.Moderation_Phrase_Hit h WHERE h.Phrase = p.ID)");
	console.log("Trigger_Count der Phrasen aus dem Trefferprotokoll berechnet.");
}

await client.end();
process.exit(0);
