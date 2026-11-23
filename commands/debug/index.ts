import { Script, createContext } from "node:vm";
import crypto from "node:crypto";
import { declare } from "../../classes/command.ts";
import type { Channel } from "../../classes/channel.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import * as gql from "../../utils/twitch-gql.ts";
import { idOf, modShortcuts } from "./mod-shortcuts.ts";

// Supibots commands/debug (alexmoderat, 23.10.2026: "Supibot debug + Schwaerzen"). Aus sb-v2s eval dazu:
// - Aliase eval/js
// - nur alexmoderat selbst, nicht jeder Administrator: das ist Remote Code Execution mit vollem Prozesszugriff
//   (sb-v2, 25.08.2026 - bei einer fremd betriebenen Instanz waere "Administrator" zu weit)
// - Zugangsdaten werden in der Ausgabe geschwaerzt: das Script bekommt die echte Umgebung, sonst schlagen Aufrufe
//   mit "Invalid token" fehl; geschwaerzt wird erst die fertige Antwort.
// Supibots importGist entfaellt (es gibt keinen pastebin-Command).

const OWNER_LOGIN = "alexmoderat";
const SECRET_KEY = /token|secret|password|webhook|key/i;
const MIN_SECRET_LENGTH = 8; // kurze Werte nicht pauschal ersetzen
const REDACTED = "[redacted]";

/** Alle Secret-Werte aus der Umgebung (.env) */
export const collectSecrets = (env: NodeJS.ProcessEnv = process.env): Set<string> => {
	const result = new Set<string>();
	for (const [key, value] of Object.entries(env)) {
		if (SECRET_KEY.test(key) && typeof value === "string" && value.length >= MIN_SECRET_LENGTH) {
			result.add(value);
		}
	}

	return result;
};

export const scrub = (text: string, secrets: ReadonlySet<string>) => {
	let result = text;
	for (const secret of secrets) {
		result = result.split(secret).join(REDACTED);
	}

	return result;
};

/** Namen der Channels, deren Twitch-ID gerade live gemeldet ist */
export const liveChannelNames = (channels: readonly Pick<Channel, "Name" | "Specific_ID">[], liveIds: ReadonlySet<string>) => (
	channels.filter(i => i.Specific_ID && liveIds.has(i.Specific_ID)).map(i => i.Name)
);

/**
 * Kuerzel fuer den eval (alexmoderat, 05.11.2026: "kuerzer wie hier" - anderer Bot mit sb.svc.twitch.gql.getUser).
 * z. B. "=js return live().join(', ')" oder "=js return (await gql.getUserInfo('kattah'))?.followers".
 */
const shortcuts = () => {
	const twitch = sb.Platform.getAsserted("twitch") as TwitchPlatform;
	const channels = () => sb.Channel.getJoinableForPlatform(twitch);

	return {
		twitch,
		channels,
		live: () => liveChannelNames(channels(), twitch.liveIds),
		gql,
		helix: core.Got.get("Helix"),
		mod: modShortcuts,
		id: idOf,
		// Kuerzel fuer sb.modules.moderation (Momentaufnahme pro Aufruf)
		moderation: sb.modules.moderation
	};
};

export default declare({
	Name: "debug",
	Aliases: ["eval", "js"],
	Cooldown: 0,
	Description: "supiniHack",
	Usage: "debug <code> | debug return <code> | debug function:<expression> <args…> — shortcuts: sb.modules.moderation, twitch, channels(), live(), gql, helix, mod.restrict/ban/timeout/unban, id(), moderation",
	Flags: ["owner", "skip-banphrase"],
	Params: [{ name: "function", type: "string" }],
	Whitelist_Response: "Only administrators can access the debug command!",
	Code: async function debug (context, ...args) {
		const permissions = await context.getUserPermissions();
		if (!permissions.administrator || context.user.Name !== OWNER_LOGIN) {
			return { success: false, reply: `Only administrators can access the debug command!` };
		}

		const string = args.join(" ");
		let scriptArgs: string[] | undefined;
		let scriptString: string;
		if (context.params.function) {
			scriptString = context.params.function;
			scriptArgs = [...args];
		}
		else if (!string.includes("return")) {
			scriptString = string;
		}
		else {
			scriptString = `(async () => {"use strict"; \n${string}\n})()`;
		}

		const secrets = collectSecrets();
		let script;
		try {
			script = new Script(scriptString);
		}
		catch (e) {
			console.log(e);
			return { success: false, reply: scrub(`Parse: ${String(e)}`, secrets) };
		}

		try {
			const scriptContext = createContext({
				crypto,
				version: process.version,
				context,
				sb,
				core,
				...shortcuts(),
				args: scriptArgs ?? []
			});

			let result = await script.runInNewContext(scriptContext, { timeout: 2500 }) as unknown;
			if (typeof result === "undefined") {
				return { success: true, reply: "Done" };
			}

			// Kompakt wie bei den anderen Bots ("sb js sb.modules.moderation" -> {"banphrasesTriggered":155,"config":{...}})
			if ((result as object | null)?.constructor?.name === "Object" || Array.isArray(result) || typeof (result as { toJSON?: unknown; } | null)?.toJSON === "function") {
				result = JSON.stringify(result);
			}

			return { success: true, reply: scrub(String(result), secrets) };
		}
		catch (e) {
			console.log(e);
			return { success: false, reply: scrub(`Execute: ${String(e)}`, secrets) };
		}
	},
	Dynamic_Description: null
});
