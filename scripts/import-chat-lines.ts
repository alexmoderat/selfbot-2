// Einmalig: Chat-Log-Verlauf des Live-Bots (Postgres chatLines, rund 10 Mio Zeilen) in selfbot2_chat_line.<channel> uebernehmen.
// Die schon vom Neubau geschriebenen Zeilen werden hinter die alten verschoben (ID + Versatz), damit "lastline"/"firstline"
// weiter nach ID sortieren koennen; die alten bekommen die IDs 1..N. Laeuft bei laufendem Bot (Tabelle kurz gesperrt).
//   node --env-file=.env scripts/import-chat-lines.ts [--apply] [--only kanalname,...]
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import pg from "pg";
import { Query } from "supi-core";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const onlyIndex = args.indexOf("--only");
const only = (onlyIndex >= 0) ? args[onlyIndex + 1].split(",").map(i => i.trim().toLowerCase()) : null;
const DONE_FILE = "/root/backups/selfbot-live-2026-11-24/chat-import-done.json";
const BATCH = 2000;
const SCHEMA = "selfbot2_chat_line";

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}

const { postgres: cfg } = JSON.parse(readFileSync("/root/selfbot-next/config.json", "utf8")) as { postgres: { host: string; port: number; user: string; password: string; database: string; }; };
pg.types.setTypeParser(20, (value: string) => value);
const client = new pg.Client(cfg);
await client.connect();
const maria = new Query({ user: MARIA_USER, password: MARIA_PASSWORD, host: MARIA_HOST, connectionLimit: 1 });

const done: Record<string, number> = (existsSync(DONE_FILE)) ? JSON.parse(readFileSync(DONE_FILE, "utf8")) : {};
const names = new Map((await maria.raw("SELECT ID, Name FROM selfbot2_core.Channel") as { ID: number; Name: string; }[]).map(i => [i.ID, i.Name]));
const counts = (await client.query(`select channel::int as channel, count(*)::int as n from "chatLines" group by channel order by channel`)).rows as { channel: number; n: number; }[];
const escape = (value: string) => maria.escapeString(value.replaceAll("\u0000", ""));
const datetime = (value: Date) => `'${value.toISOString().replace("T", " ").replace("Z", "")}'`;

let total = 0;
let channelsDone = 0;
for (const { channel, n } of counts) {
	const name = names.get(channel);
	if (!name || (only && !only.includes(name))) {
		console.log(`- Channel ${channel}: ${(name) ? "uebersprungen (--only)" : "ohne Eintrag im Neubau"} (${n} Zeilen)`);
		continue;
	}
	else if (done[name] !== undefined) {
		console.log(`- ${name}: schon importiert (${done[name]} Zeilen)`);
		continue;
	}

	console.log(`- ${name}: ${n} Zeilen`);
	if (!apply) {
		total += n;
		continue;
	}

	await maria.raw(`
		CREATE TABLE IF NOT EXISTS ${SCHEMA}.\`${name}\` (
			\`ID\` INT(11) UNSIGNED NOT NULL AUTO_INCREMENT,
			\`Platform_ID\` VARCHAR(100) NOT NULL,
			\`Text\` TEXT NOT NULL,
			\`Posted\` DATETIME(3) NOT NULL,
			PRIMARY KEY (\`ID\`),
			INDEX \`Platform_ID\` (\`Platform_ID\`)
		) COLLATE=\`utf8mb4_general_ci\` ENGINE=InnoDB PAGE_COMPRESSED=1
	`);

	// Neue Zeilen hinter die alten schieben (kurz gesperrt), Zaehler hinter das Maximum setzen
	const offset = n + 1000;
	await maria.raw(`LOCK TABLES ${SCHEMA}.\`${name}\` WRITE`);
	try {
		await maria.raw(`UPDATE ${SCHEMA}.\`${name}\` SET ID = ID + ${offset} ORDER BY ID DESC`);
		const max = ((await maria.raw(`SELECT COALESCE(MAX(ID), 0) AS m FROM ${SCHEMA}.\`${name}\``)) as { m: number; }[])[0].m;
		await maria.raw(`ALTER TABLE ${SCHEMA}.\`${name}\` AUTO_INCREMENT = ${Math.max(max, offset) + 1}`);
	}
	finally {
		await maria.raw("UNLOCK TABLES");
	}

	let next = 1;
	let last: string | null = null;
	for (;;) {
		const result: { rows: { _id: string; userId: string | null; text: string | null; posted: Date; }[]; } = (last === null)
			? await client.query(`select _id, "userId", text, posted from "chatLines" where channel = $1 order by _id limit ${BATCH}`, [channel])
			: await client.query(`select _id, "userId", text, posted from "chatLines" where channel = $1 and _id > $2 order by _id limit ${BATCH}`, [channel, last]);
		if (result.rows.length === 0) {
			break;
		}

		last = result.rows.at(-1)?._id ?? null;
		const lines = result.rows
			.filter(i => i.text !== null && i.userId !== null)
			.map(i => `(${next++}, '${escape(String(i.userId))}', '${escape(String(i.text))}', ${datetime(new Date(i.posted))})`);
		if (lines.length > 0) {
			await maria.raw(`INSERT INTO ${SCHEMA}.\`${name}\` (ID, Platform_ID, Text, Posted) VALUES ${lines.join(",")}`);
		}
	}

	done[name] = next - 1;
	writeFileSync(DONE_FILE, JSON.stringify(done));
	total += next - 1;
	channelsDone++;
	console.log(`  ${name}: ${next - 1} Zeilen geschrieben (${channelsDone}. Channel, ${total} gesamt)`);
}

console.log(`${(apply) ? "Fertig" : "Probelauf"}: ${total} Zeilen`);
await client.end();
process.exit(0);
