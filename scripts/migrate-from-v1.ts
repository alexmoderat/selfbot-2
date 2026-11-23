// Kopiert Tabellen aus dem alten Schema (selfbot_data) ins neue (selfbot2_data). Nur lesend auf der alten Seite;
// auf der neuen Seite INSERT IGNORE (vorhandene Zeilen bleiben, ein erneuter Lauf ergaenzt nur Neues).
// Standard ist ein Probelauf (zaehlt nur). Scharf mit --apply. Tabellen mit Fremdschluessel auf Channel oder User_Alias
// brauchen vorher den Import dieser Tabellen (IDs bleiben gleich) und werden uebersprungen, solange --with-fk fehlt.
//   node --env-file=.env scripts/migrate-from-v1.ts [--apply] [--with-fk] [Tabelle ...]
import { Query } from "supi-core";

const OLD_SCHEMA = "selfbot_data";
const NEW_SCHEMA = "selfbot2_data";

/** Statistik-Tabellen, die ohne Channel-/User-IDs der alten Datenbank auskommen */
const DEFAULT_TABLES = [
	"Stream_Streak_Day", "Stream_Last_Start", "Stream_Log", "Streak_Extra_Channel",
	"Stream_Hours_Month", "Stream_Hours_First_Seen", "Category_Hours_Month", "Category_Hours_First_Seen", "Category_Day_Range",
	"Peak_Viewers", "Bot_Record", "Watch_Streak", "Moderation_Ban_Log", "First_Message_Sighting"
];

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const withFk = args.includes("--with-fk");
const requested = args.filter(i => !i.startsWith("--"));
const tables = (requested.length > 0) ? requested : DEFAULT_TABLES;

const query = new Query({ user: MARIA_USER, password: MARIA_PASSWORD, host: MARIA_HOST, connectionLimit: 1 });
const columnsOf = async (schema: string, table: string) => (await query.raw(
	`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '${schema}' AND TABLE_NAME = '${table}' ORDER BY ORDINAL_POSITION`
) as { name: string; }[]).map(i => i.name);
const hasForeignKey = async (schema: string, table: string) => ((await query.raw(
	`SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = '${schema}' AND TABLE_NAME = '${table}'`
) as { n: number | bigint; }[])[0].n) > 0;
const count = async (schema: string, table: string) => Number(((await query.raw(`SELECT COUNT(*) AS n FROM \`${schema}\`.\`${table}\``)) as { n: number | bigint; }[])[0].n);

console.log(`${(apply) ? "SCHARF" : "Probelauf"}: ${OLD_SCHEMA} -> ${NEW_SCHEMA}`);
for (const table of tables) {
	const [oldColumns, newColumns] = await Promise.all([columnsOf(OLD_SCHEMA, table), columnsOf(NEW_SCHEMA, table)]);
	if (oldColumns.length === 0 || newColumns.length === 0) {
		console.log(`- ${table}: uebersprungen (fehlt ${(oldColumns.length === 0) ? "alt" : "neu"})`);
		continue;
	}
	else if (!withFk && await hasForeignKey(NEW_SCHEMA, table)) {
		console.log(`- ${table}: uebersprungen (Fremdschluessel, --with-fk setzen, wenn Channel/User_Alias importiert sind)`);
		continue;
	}

	const common = newColumns.filter(i => oldColumns.some(j => j.toLowerCase() === i.toLowerCase()));
	const list = common.map(i => `\`${i}\``).join(", ");
	const [before, source] = await Promise.all([count(NEW_SCHEMA, table), count(OLD_SCHEMA, table)]);
	if (apply) {
		await query.raw(`INSERT IGNORE INTO \`${NEW_SCHEMA}\`.\`${table}\` (${list}) SELECT ${list} FROM \`${OLD_SCHEMA}\`.\`${table}\``);
	}

	const after = (apply) ? await count(NEW_SCHEMA, table) : before;
	console.log(`- ${table}: alt ${source}, neu vorher ${before}${(apply) ? `, nachher ${after}` : ""}, Spalten: ${common.length}/${newColumns.length}`);
}

process.exit(0);
