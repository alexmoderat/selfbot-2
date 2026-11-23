// Gemeinsame Test-Hilfen fuer Command-Tests ohne Plattform/DB (aus sb-v2 portierte Tests rufen Code() direkt auf)
import type { CommandDefinition } from "../../classes/command.ts";

/** Minimaler Context: Anzeigename "Alex", der Channel, Prefix "!" */
export const fakeContext = (channel: string) => ({
	displayName: "Alex",
	user: { Name: "alex", ID: 1 },
	channel: { Name: channel, ID: 1 },
	usedPrefix: "!",
	invocation: "",
	params: {},
	sendIntermediateMessage: async (_text: string) => {}
});

/**
 * Code() direkt aufrufen. Wie in sb-v2: verteilt der Command auf mehrere Nachrichten ({ reply: null }), kommt null
 * zurueck - die sb-v2-Tests pruefen genau darauf.
 */
export const callCommand = async (command: CommandDefinition, context: Record<string, unknown>, ...args: string[]) => {
	const code = command.Code as unknown as (this: unknown, ctx: unknown, ...a: string[]) => Promise<{ reply?: string | null; } | null>;
	const result = await code.call(command, { ...fakeContext("x"), ...context }, ...args);
	return (result && result.reply === null) ? null : result;
};
