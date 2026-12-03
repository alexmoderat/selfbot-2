/**
 * "uses" der Notify-Eintraege (ninou2, 03.12.2026): je ausgeloeste Meldung eine Zeile in Notify_Use, egal wie oft sie wiederholt
 * gepostet wird. Die Anzahl und die Zeitliste im Dashboard kommen beide aus dieser Tabelle.
 */
export type NotifyKind = "live" | "title" | "tweet";

const quoted = (value: string | null) => (value) ? `'${core.Query.escapeString(value)}'` : "NULL";

/** liefert die ID der Zeile, damit der Live-Titel nachgereicht werden kann (kommt erst Sekunden spaeter) */
export const recordUse = async (kind: NotifyKind, channelId: number, userAlias: number, target: string, detail: string | null = null): Promise<number | null> => {
	try {
		const result = await core.Query.raw(`INSERT INTO selfbot2_data.Notify_Use (Kind, Channel, User_Alias, Target, Detail) VALUES ('${kind}', ${Number(channelId)}, ${Number(userAlias)}, ${quoted(target)}, ${quoted(detail)})`) as { insertId?: number | bigint; } | undefined;
		return (result?.insertId) ? Number(result.insertId) : null;
	}
	catch (e) {
		console.warn(`[notify-use] ${kind} ${target}`, e);
		return null;
	}
};

export const setUseDetail = async (ids: readonly number[], detail: string) => {
	if (ids.length === 0) {
		return;
	}
	await core.Query.raw(`UPDATE selfbot2_data.Notify_Use SET Detail = ${quoted(detail)} WHERE ID IN (${ids.map(Number).join(",")})`)
		.catch((e: unknown) => console.warn("[notify-use] Detail", e));
};

/** SQL-Ausdruck: Bedingung auf die Zeilen eines Eintrags; alle Teile sind Spaltennamen oder bereits escapte Werte */
export const useCondition = (kind: NotifyKind, channel: string, userAlias: string, target: string) => (
	`Kind = '${kind}' AND Channel = ${channel} AND User_Alias = ${userAlias} AND Target = ${target}`
);
