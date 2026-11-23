/**
 * Reine Helfer fuer scripts/migrate-from-live.ts (Postgres des Live-Bots -> MariaDB selfbot2). Ohne Netzwerk und DB testbar.
 */

/** Postgres-Spalte (camelCase) zur Spalte der MariaDB (Pascal_Snake): "Ignore_VIP" -> "ignoreVip", "ID" -> "_id" */
export const pgColumnOf = (column: string) => {
	if (column === "ID") {
		return "_id";
	}

	return column.split("_").map((part, index) => {
		const lower = part.toLowerCase();
		return (index === 0) ? lower : `${lower[0].toUpperCase()}${lower.slice(1)}`;
	}).join("");
};

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** UTC als "YYYY-MM-DD HH:MM:SS.mmm" (DATETIME) bzw. "YYYY-MM-DD" (DATE) */
export const formatDate = (date: Date, dateOnly = false) => {
	const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
	return (dateOnly) ? day : `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}`;
};

export type ColumnInfo = { name: string; type: string; };

/** Wert fuer ein INSERT: escape ist die Escape-Funktion der Datenbankverbindung (ohne Anfuehrungszeichen) */
export const sqlValue = (value: unknown, column: ColumnInfo, escape: (text: string) => string): string => {
	if (value === null || value === undefined) {
		return "NULL";
	}
	else if (value instanceof Date) {
		return (Number.isNaN(value.getTime())) ? "NULL" : `'${formatDate(value, column.type === "date")}'`;
	}
	else if (typeof value === "boolean") {
		return (value) ? "1" : "0";
	}
	else if (typeof value === "number") {
		return (Number.isFinite(value)) ? String(value) : "NULL";
	}
	else if (typeof value === "object") {
		return `'${escape(JSON.stringify(value))}'`;
	}

	return `'${escape(String(value))}'`;
};

/** Channel-Mode fuer den Import: "keep" uebernimmt den Live-Wert, sonst feste Vorgabe (Standard Inactive: der Neubau joint nichts) */
export type ModeOption = "inactive" | "read" | "keep";
export const importedMode = (mode: string | null | undefined, option: ModeOption) => {
	const valid = ["Inactive", "Read", "Write", "VIP", "Moderator"];
	if (option === "keep") {
		return (mode && valid.includes(mode)) ? mode : "Inactive";
	}

	return (option === "read" && mode && mode !== "Inactive") ? "Read" : "Inactive";
};

/** channels.logging (JSON-Liste) -> SET-Wert */
export const loggingSet = (logging: unknown) => {
	const allowed = new Set(["Lines", "Meta"]);
	const list = (Array.isArray(logging)) ? logging.filter((i): i is string => typeof i === "string" && allowed.has(i)) : [];
	return list.join(",");
};

export type DataEntry = { property: string; value: string; };

/** data-JSON eines Channels/Users -> Zeilen fuer Channel_Data/User_Alias_Data; unbekannte Eigenschaften oder falsche Typen werden gemeldet */
export const dataEntries = (
	data: unknown,
	schema: Record<string, string>
): { entries: DataEntry[]; skipped: string[]; } => {
	const entries: DataEntry[] = [];
	const skipped: string[] = [];
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		return { entries, skipped };
	}

	for (const [property, value] of Object.entries(data as Record<string, unknown>)) {
		const type = schema[property] as string | undefined;
		if (value === null || value === undefined) {
			continue;
		}
		else if (!type) {
			skipped.push(`${property} (unbekannt)`);
			continue;
		}

		const ok = (type === "object") ? (typeof value === "object" && !Array.isArray(value)) : typeof value === type;
		if (!ok) {
			skipped.push(`${property} (Typ ${typeof value}, erwartet ${type})`);
			continue;
		}

		entries.push({ property, value: JSON.stringify(value) });
	}

	return { entries, skipped };
};
