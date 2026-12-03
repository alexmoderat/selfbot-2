// Uebernimmt aus dem alten kletztenbrot-sb, was die Moderation braucht: Mod-Channels, Banphrases, Presets, Admins.
// Liest nur auf der alten Seite. Standard ist ein Probelauf (zaehlt und prueft, schreibt nichts).
//
//   node --env-file=.env scripts/migrate-from-kletztenbrot.ts [--apply] [--mode inactive|keep] [--with-maria-phrases]
//        [--old-config /root/kletztenbrot-sb/config/config.json]
//
// --mode                inactive (Standard): neue Channels werden nicht gejoint, sonst moderieren zwei Bots doppelt.
//                       keep: auf Moderator setzen (erst beim Umstieg, wenn der alte Bot aus ist).
// --with-maria-phrases  auch die globalen Phrasen aus der MariaDB. Der alte Live-Filter liest sie NICHT (nur Postgres),
//                       mit ihnen bannt der neue Bot also mehr als der alte.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { Query } from "supi-core";

const args = process.argv.slice(2);
const option = (name: string) => { const i = args.indexOf(`--${name}`); return (i >= 0) ? args[i + 1] : undefined; };
const apply = args.includes("--apply");
const keep = option("mode") === "keep";
const withMaria = args.includes("--with-maria-phrases");
const old = JSON.parse(readFileSync(option("old-config") ?? "/root/kletztenbrot-sb/config/config.json", "utf8"));

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}

type Row = Record<string, any>;
const source = new pg.Client({ host: old.database.host, port: old.database.port, database: old.database.name, user: old.database.user, password: old.database.password });
await source.connect();
await source.query("SET default_transaction_read_only = on");
const oldMaria = new Query({ user: old.mariadb.user, password: old.mariadb.password, host: old.mariadb.host ?? "127.0.0.1", connectionLimit: 1 });
const target = new Query({ user: MARIA_USER, password: MARIA_PASSWORD, host: MARIA_HOST, connectionLimit: 1 });

const pgRows = async (sql: string) => (await source.query(sql)).rows as Row[];
const mariaRows = async (table: string) => await oldMaria.raw(`SELECT * FROM \`${old.mariadb.database}\`.\`${table}\``) as Row[];
const str = (value: unknown) => (value === null || value === undefined) ? "NULL" : `'${target.escapeString(String(value))}'`;

// Channels: nur wo der Bot Mod ist (plus eigener Channel), ohne bewusst verlassene und gesperrte
const skip = new Set([
	...(await mariaRows("parted_channels")).map(i => i.login),
	...(await pgRows("SELECT login FROM blacklist")).map(i => i.login)
]);
const moderated = await mariaRows("moderated_channels_cache");
const channels = new Map<string, string>();
for (const row of moderated) {
	const login = String(row.login ?? row.broadcaster_login).toLowerCase();
	if (!skip.has(login)) {
		channels.set(login, String(row.broadcaster_id));
	}
}
const self = String(old.username).toLowerCase();
const joined = await mariaRows("joined_channels");
const selfId = joined.find(i => i.login === self)?.broadcaster_id ?? old.botUserId;
if (selfId) {
	channels.set(self, String(selfId));
}

const globalPhrases = [
	...await pgRows("SELECT * FROM ban_phrases ORDER BY id"),
	...(withMaria ? await mariaRows("ban_phrases") : [])
];
const presets = await pgRows("SELECT * FROM presets");
const presetPhrases = await pgRows("SELECT * FROM preset_phrases");
const presetChannels = await pgRows("SELECT * FROM channel_presets");
const admins = (await pgRows("SELECT username FROM admins")).map(i => String(i.username).toLowerCase());

const broken = [...globalPhrases, ...presetPhrases].filter((i) => {
	if (!i.is_regex) {
		return false;
	}
	try {
		new RegExp(i.phrase, i.regex_flags || "i");
		return false;
	}
	catch {
		return true;
	}
});

console.log(`Channels: ${channels.size} (${moderated.length} laut Mod-Cache, ${skip.size} ausgeschlossene Namen), Mode ${(keep) ? "Moderator" : "Inactive"}`);
console.log(`Globale Banphrases: ${globalPhrases.length}${(withMaria) ? " (Postgres + MariaDB)" : " (nur Postgres, wie der alte Live-Filter)"}`);
console.log(`Presets: ${presets.length}, Preset-Phrasen: ${presetPhrases.length}, aktiviert in: ${presetChannels.map(i => `${i.channel}/${i.preset_name}`).join(", ") || "-"}`);
console.log(`Admins: ${admins.join(", ") || "-"}`);
console.log(`Defekte Regex: ${broken.length}${(broken.length) ? ` (${broken.map(i => i.phrase).join(" | ")})` : ""}`);

if (!apply) {
	console.log("Probelauf, nichts geschrieben. Mit --apply uebernehmen.");
	process.exit(0);
}

const one = async (sql: string) => (await target.raw(sql) as Row[])[0];

for (const [name, id] of channels) {
	const mode = (keep) ? "Moderator" : "Inactive";
	// Vorhandene Zeilen nur bei --mode keep anfassen, damit der Testchannel nicht abgeschaltet wird
	await target.raw(`INSERT INTO selfbot2_core.Channel (Name, Platform, Specific_ID, Mode, Logging) VALUES (${str(name)}, 1, ${str(id)}, '${mode}', NULL)
		ON DUPLICATE KEY UPDATE Name = VALUES(Name)${(keep) ? ", Mode = VALUES(Mode)" : ""}`);
}

const addPhrase = async (row: Row, presetId: number | null) => {
	const where = `Channel IS NULL AND Preset ${(presetId === null) ? "IS NULL" : `= ${presetId}`} AND Phrase = ${str(row.phrase)}`;
	if (await one(`SELECT ID FROM selfbot2_data.Moderation_Phrase WHERE ${where}`)) {
		return 0;
	}
	await target.raw(`INSERT INTO selfbot2_data.Moderation_Phrase (UUID, Preset, Name, Phrase, Reason, Duration, Is_Regex, Regex_Flags, Ignore_VIP, Ignore_Sub, Escalate, Added_By)
		VALUES (${str(randomUUID())}, ${presetId ?? "NULL"}, ${str(row.name ?? null)}, ${str(row.phrase)}, ${str(row.reason ?? "")}, ${Number(row.duration) || "NULL"},
		${Number(Boolean(Number(row.is_regex)))}, ${str(row.regex_flags || "i")}, ${Number(Boolean(Number(row.ignore_vip)))}, ${Number(Boolean(Number(row.ignore_sub)))}, ${Number(Boolean(Number(row.escalate)))}, 'import')`);
	return 1;
};

let added = 0;
for (const row of globalPhrases.filter(i => !broken.includes(i))) {
	added += await addPhrase(row, null);
}
for (const preset of presets) {
	await target.raw(`INSERT IGNORE INTO selfbot2_data.Moderation_Preset (Name, Description, Auto_Enable, Created_By) VALUES (${str(preset.name)}, ${str(preset.description)}, ${Number(preset.auto_enable)}, ${str(preset.created_by)})`);
	const { ID } = await one(`SELECT ID FROM selfbot2_data.Moderation_Preset WHERE Name = ${str(preset.name)}`);
	for (const row of presetPhrases.filter(i => i.preset_name === preset.name && !broken.includes(i))) {
		added += await addPhrase(row, Number(ID));
	}
	for (const link of presetChannels.filter(i => i.preset_name === preset.name)) {
		await target.raw(`INSERT IGNORE INTO selfbot2_data.Moderation_Preset_Channel (Preset, Channel, Enabled_By)
			SELECT ${Number(ID)}, ID, ${str(link.enabled_by)} FROM selfbot2_core.Channel WHERE Platform = 1 AND Name = ${str(link.channel)}`);
	}
}

for (const name of admins) {
	await target.raw(`INSERT IGNORE INTO selfbot2_core.User_Alias (Name) VALUES (${str(name)})`);
	await target.raw(`REPLACE INTO selfbot2_core.User_Alias_Data (User_Alias, Property, Value) SELECT ID, 'administrator', 'true' FROM selfbot2_core.User_Alias WHERE Name = ${str(name)}`);
}

console.log(`Uebernommen: ${channels.size} Channels, ${added} neue Phrasen, ${presets.length} Preset(s), ${admins.length} Admin(s)`);
process.exit(0);
