/**
 * Ausloesenden Befehl in Klammern ans Ende der Antwort haengen, z. B. '... this year] [!ll]' - nur fuer ninou2, wenn sie
 * selbst einen Command ausloest (ninou2, 13.11.2026: "can i get it for me only ( when me the user trigger the command )";
 * Ziel: Antworten in den Logs leichter finden). alexmoderat hatte die Variante fuer alle am 11.11.2026 entfernt, deshalb
 * bewusst nur fuer diesen einen User. !csi (streaminfoschange) bleibt ohne, weil dessen Antwort zum Zurueckkopieren gedacht ist.
 * Aus dem Live-Bot (util/trigger-suffix.js).
 */
export const SUFFIX_USER_IDS: ReadonlySet<number> = new Set([4293]); // ninou2 (interne User-ID)
export const EXCLUDED_COMMANDS: ReadonlySet<string> = new Set(["streaminfoschange"]);

export type TriggerInfo = { invocation?: string | null; usedPrefix?: string | null; userId?: number | null; commandName?: string | null; };

export const triggerOf = (info: TriggerInfo) => {
	if (!info.invocation || info.userId === null || info.userId === undefined || !SUFFIX_USER_IDS.has(info.userId) || EXCLUDED_COMMANDS.has(info.commandName ?? "")) {
		return null;
	}

	return `[${(info.usedPrefix ?? "!").trimStart()}${info.invocation}]`;
};

/** Text mit angehaengtem Befehl; der Text wird gekuerzt, damit beides ins Nachrichtenlimit passt */
export const withTrigger = (text: string, info: TriggerInfo, limit: number) => {
	const trigger = triggerOf(info);
	if (!trigger || !text) {
		return text;
	}

	const room = limit - trigger.length - 1;
	const trimmed = (text.length > room) ? `${text.slice(0, room - 1)}…` : text;
	return `${trimmed} ${trigger}`;
};
