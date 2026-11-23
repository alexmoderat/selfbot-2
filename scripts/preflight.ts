// Umstiegs-Vorabpruefung: schreibt nichts, gibt keine Zugangsdaten aus.
//   node --env-file=.env scripts/preflight.ts
import { createServer } from "node:net";
import { Query } from "supi-core";

import { getConfig } from "../config.ts";
import { joinMinutes, missingEnv, missingScopes, modeSummary, worst, type Check } from "../utils/preflight.ts";

const checks: Check[] = [];
const add = (name: string, status: Check["status"], detail: string) => checks.push({ name, status, detail });
const env = process.env;

// 1. Umgebung
const missing = missingEnv(env);
add(".env", (missing.length) ? "fail" : "ok", (missing.length) ? `fehlt: ${missing.join(", ")}` : "alle Pflichtwerte gesetzt");
add("TWITCH_WEB_TOKEN", (env.TWITCH_WEB_TOKEN) ? "ok" : "warn", (env.TWITCH_WEB_TOKEN) ? "gesetzt (Mod-Topics, Fake-Live-Meldung)" : "fehlt: PubSub-Mod-Topics (Moderation) laufen dann nicht");
add("REDIS_DB", (env.REDIS_DB === "10") ? "ok" : "warn", `REDIS_DB=${env.REDIS_DB ?? "(leer)"} - der alte Bot nutzt 9, der Neubau 10`);

// 2. Config und Ports
let config: ReturnType<typeof getConfig> | null = null;
try {
	config = getConfig();
	add("config.json", "ok", `gelesen, Prefix '${config.modules.commands.prefix}', IRC: ${config.values.irc.maxChannelsPerConnection} Channels/Verbindung, Limits ${config.values.irc.rateLimits}`);
}
catch (e) {
	add("config.json", "fail", String(e).slice(0, 200));
}

const portFree = async (port: number) => await new Promise<boolean>((resolve) => {
	const server = createServer();
	server.once("error", () => resolve(false));
	server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
});
if (config) {
	const net = config.platforms.find(i => i.type === "net");
	for (const [name, port] of [["API", config.api.port], ["Konsole", (net?.platform as { port?: number; } | undefined)?.port ?? 0]] as const) {
		if (port) {
			add(`Port ${port} (${name})`, (await portFree(port)) ? "ok" : "fail", ((await portFree(port)) ? "frei" : "belegt - laeuft schon etwas darauf (der Bot selbst?)"));
		}
	}
}

// 3. Datenbank
if (env.MARIA_USER && env.MARIA_PASSWORD && env.MARIA_HOST) {
	const query = new Query({ user: env.MARIA_USER, password: env.MARIA_PASSWORD, host: env.MARIA_HOST, connectionLimit: 1 });
	try {
		const modes = await query.raw("SELECT Mode, COUNT(*) AS Count FROM selfbot2_core.Channel GROUP BY Mode") as { Mode: string; Count: number | bigint; }[];
		const total = modes.reduce((sum, i) => sum + Number(i.Count), 0);
		add("selfbot2_core.Channel", (total > 0) ? "ok" : "fail", `${total} Channels: ${modeSummary(modes)}`);
		const active = modes.filter(i => i.Mode !== "Inactive").reduce((sum, i) => sum + Number(i.Count), 0);
		add("Channel-Modes", (active > 0) ? "warn" : "ok", (active > 0) ? `${active} Channels nicht Inactive - laeuft der alte Bot dort noch, moderieren beide doppelt` : "alle Inactive (sicher, bis der Import mit --mode keep laeuft)");
		if (config && total > 0) {
			add("IRC-Join-Dauer", "ok", `etwa ${joinMinutes(modes.filter(i => i.Mode !== "Inactive").reduce((s, i) => s + Number(i.Count), 0) || total, config.values.irc.rateLimits)} min fuer alle gejointen Channels`);
		}

		const users = await query.raw("SELECT COUNT(*) AS n FROM selfbot2_core.User_Alias") as { n: number | bigint; }[];
		const phrases = await query.raw("SELECT COUNT(*) AS n FROM selfbot2_data.Moderation_Phrase") as { n: number | bigint; }[];
		add("Daten", (Number(users[0].n) > 0 && Number(phrases[0].n) > 0) ? "ok" : "fail", `${Number(users[0].n)} User, ${Number(phrases[0].n)} Banphrases`);
	}
	catch (e) {
		add("MariaDB", "fail", String(e).slice(0, 200));
	}
}

// 4. Twitch-Token
const token = env.TWITCH_USER_TOKEN;
if (token) {
	try {
		const response = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${token}` } });
		const body = await response.json() as { login?: string; expires_in?: number; scopes?: string[]; client_id?: string; };
		if (!response.ok) {
			add("User-Token", "fail", `Twitch lehnt ab (${response.status})`);
		}
		else {
			const lacking = missingScopes(body.scopes ?? []);
			add("User-Token", (lacking.length) ? "fail" : "ok", `${body.login}, laeuft ${(body.expires_in) ? `${Math.round(body.expires_in / 3600)} h` : "nicht"} ab${(lacking.length) ? `, fehlende Scopes: ${lacking.join(", ")}` : ", alle Scopes da"}`);
			if (env.TWITCH_USER_CLIENT_ID && body.client_id !== env.TWITCH_USER_CLIENT_ID) {
				add("User-Token Client-ID", "fail", "TWITCH_USER_CLIENT_ID passt nicht zum Token");
			}
		}
	}
	catch (e) {
		add("User-Token", "fail", String(e).slice(0, 160));
	}
}
if (env.TWITCH_WEB_TOKEN) {
	try {
		const response = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${env.TWITCH_WEB_TOKEN}` } });
		add("Web-Token", (response.ok) ? "ok" : "fail", (response.ok) ? "gueltig" : `Twitch lehnt ab (${response.status}) - neu aus dem auth-token-Cookie holen`);
	}
	catch (e) {
		add("Web-Token", "fail", String(e).slice(0, 160));
	}
}

const icon = { ok: "OK  ", warn: "WARN", fail: "FAIL" } as const;
for (const check of checks) {
	console.log(`[${icon[check.status]}] ${check.name}: ${check.detail}`);
}
const result = worst(checks);
console.log(`\nErgebnis: ${(result === "ok") ? "bereit" : (result === "warn") ? "bereit mit Hinweisen" : "NICHT bereit"}`);
process.exit((result === "fail") ? 1 : 0);
