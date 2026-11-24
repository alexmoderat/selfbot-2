// Einmalig: Channel-Eigenschaft raidNotify (Raid Notify, Live-Bot) aus Postgres nach selfbot2_core.Channel_Data uebernehmen.
// Aufruf: node scripts/import-raid-notify.ts | mariadb   (gibt SQL aus, aendert selbst nichts)
import { readFileSync } from "node:fs";
import pg from "pg";

const { postgres: cfg } = JSON.parse(readFileSync("/root/selfbot-next/config.json", "utf8")) as { postgres: { host: string; port: number; user: string; password: string; database: string; }; };
const client = new pg.Client(cfg);
await client.connect();
const result = await client.query("SELECT _id, data FROM channels WHERE data ? 'raidNotify'");
const quote = (value: string) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
for (const row of result.rows as { _id: number; data: { raidNotify: unknown; }; }[]) {
	console.log(`INSERT INTO selfbot2_core.Channel_Data (Channel, Property, Value) SELECT ${row._id}, 'raidNotify', ${quote(JSON.stringify(row.data.raidNotify))} FROM selfbot2_core.Channel WHERE ID = ${row._id} ON DUPLICATE KEY UPDATE Value = VALUES(Value);`);
}
console.error(`${result.rows.length} Channel(s) mit raidNotify`);
await client.end();
