// Device-Login fuer den Rollen-Crawler: Code auf twitch.tv/activate bestaetigen, das Token landet als
// TWITCH_CRAWL_TOKEN in der .env (wird nicht ausgegeben). Aufruf: yarn crawl-login
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { GQL_CRAWL_CLIENT_ID } from "../utils/twitch-gql.ts";

const ENV_FILE = new URL("../.env", import.meta.url);

const post = async (path: string, body: Record<string, string>) => {
	const response = await fetch(`https://id.twitch.tv/oauth2/${path}`, { method: "POST", body: new URLSearchParams(body) });
	return await response.json() as Record<string, unknown>;
};

const device = await post("device", { client_id: GQL_CRAWL_CLIENT_ID, scopes: "" });
if (typeof device.device_code !== "string") {
	throw new Error(`Kein Login-Code von Twitch: ${String(device.message)}`);
}

console.log(`Oeffne ${String(device.verification_uri)} und gib den Code ${String(device.user_code)} ein (30 Minuten gueltig).`);

const deadline = Date.now() + Number(device.expires_in) * 1000;
let token: string | null = null;
while (!token && Date.now() < deadline) {
	await sleep(Number(device.interval ?? 5) * 1000);
	const result = await post("token", {
		client_id: GQL_CRAWL_CLIENT_ID,
		device_code: device.device_code,
		grant_type: "urn:ietf:params:oauth:grant-type:device_code"
	});

	if (typeof result.access_token === "string") {
		token = result.access_token;
	}
	else if (result.message !== "authorization_pending") {
		throw new Error(`Login abgebrochen: ${String(result.message)}`);
	}
}

if (!token) {
	throw new Error("Der Code ist abgelaufen, bitte neu starten.");
}

const validation = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${token}` } });
const { login } = await validation.json() as { login?: string; };

const env = await readFile(ENV_FILE, "utf8");
const line = `TWITCH_CRAWL_TOKEN=${token}`;
const updated = (/^TWITCH_CRAWL_TOKEN=.*$/m.test(env))
	? env.replace(/^TWITCH_CRAWL_TOKEN=.*$/m, line)
	: `${env}${(env.endsWith("\n")) ? "" : "\n"}${line}\n`;
await writeFile(ENV_FILE, updated);

console.log(`Angemeldet als ${login ?? "unbekannt"}, TWITCH_CRAWL_TOKEN steht in der .env. Jetzt: pm2 restart selfbot2`);
