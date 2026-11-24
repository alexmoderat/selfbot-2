import pg from "pg";

import { getConfig } from "../config.ts";

/**
 * Geteilte Daten des utility-Bots (Postgres-DB utility_next, vorher MariaDB chat_data): Sichtungen des Network-Bot-Radars,
 * Sub-Zaehler, laengste Subs, bekannte Bots, Reminder, Command-Protokoll. Gehoeren utility-next; dieser Bot liest mit und
 * schreibt nur wenige Dinge zurueck. Zugang ueber config.json "utilityPostgres" (eigene Rolle mit begrenzten Rechten).
 * Abfragen mit "?"-Platzhaltern (werden zu $1, $2, ...); das Ergebnis ist ein Array von Zeilen mit affectedRows.
 */
let pool: pg.Pool | null = null;

const getPool = () => {
	if (!pool) {
		const config = getConfig().utilityPostgres;
		if (!config) {
			throw new Error("config.json \"utilityPostgres\" fehlt (Zugang zur DB utility_next)");
		}

		pool = new pg.Pool({ ...config, max: 4, connectionTimeoutMillis: 10_000 });
		pool.on("error", e => console.warn("[utility-db] Postgres-Fehler", e.message));
	}

	return pool;
};

/** "?" -> "$1", "$2", ... (nicht in Zeichenketten in einfachen Anfuehrungszeichen) */
export const numbered = (sql: string) => {
	let count = 0;
	return sql
		.split(/('(?:[^']|'')*')/)
		.map(part => (part.startsWith("'")) ? part : part.replaceAll("?", () => `$${++count}`))
		.join("");
};

export type UtilityRows<T> = T[] & { affectedRows: number; };

export const query = async <T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []): Promise<UtilityRows<T>> => {
	try {
		const result = await getPool().query(numbered(sql), [...params]);
		return Object.assign(result.rows as T[], { affectedRows: result.rowCount ?? 0 });
	}
	catch (e) {
		console.warn("[utility-db] Abfrage fehlgeschlagen", (e as Error).message);
		throw e;
	}
};

export const end = async () => {
	await pool?.end();
	pool = null;
};
