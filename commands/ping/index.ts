import { ircReader } from "../../singletons/irc-reader.ts";
import { pubsub } from "../../singletons/pubsub.ts";
import { execSync } from "node:child_process";
import { uptime as systemUptime } from "node:os";

import { declare } from "../../classes/command.ts";

const BOT_START = Date.now();

const formatUptime = (ms: number) => {
	const s = Math.floor(ms / 1000);
	const mo = Math.floor(s / 2_592_000); // 30 Tage
	const d = Math.floor((s % 2_592_000) / 86_400);
	const h = Math.floor((s % 86_400) / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = s % 60;

	const parts = [];
	if (mo) parts.push(`${mo}mo`);
	if (d || mo) parts.push(`${d}d`);
	if (h || d || mo) parts.push(`${h}h`);
	parts.push(`${m}m`, `${sec}s`);
	return parts.join(" ");
};

let commit: string | null = null;
const getCommit = () => {
	if (commit === null) {
		try {
			commit = execSync("git rev-parse --short HEAD", { cwd: new URL("../../", import.meta.url) }).toString().trim();
		}
		catch {
			commit = "unknown";
		}
	}

	return commit;
};

// Latenz zu Twitch ueber einen leichten Helix-Aufruf (EventSub hat kein PING wie IRC)
const getTwitchLatency = async (): Promise<number | null> => {
	try {
		const start = process.hrtime.bigint();
		const response = await core.Got.get("Helix")({ url: "users", searchParams: { id: "12826" } });
		if (!response.ok) {
			return null;
		}

		return Math.round(Number(process.hrtime.bigint() - start) / 1_000_000);
	}
	catch {
		return null;
	}
};

export default declare({
	Name: "ping",
	Aliases: ["pong"],
	Cooldown: 3000,
	Description: "Shows bot and server uptime, memory usage, channel count and commit.",
	Usage: "ping",
	Flags: ["pipe", "skip-banphrase"],
	Params: [],
	Whitelist_Response: null,
	Code: async function ping (context) {
		const latency = (context.platform.name === "twitch") ? await getTwitchLatency() : null;
		const memory = (process.memoryUsage().rss / 1024 / 1024).toFixed(2);
		const twitch = sb.Platform.get("twitch");
		// Tatsaechlich per IRC gejointe Channels (nicht die Zahl der Eintraege in der Datenbank wie bei DontAddThisBot)
		const channels = (twitch) ? ircReader.status().joined : 0;

		const parts = [
			`uptime: ${formatUptime(Date.now() - BOT_START)}`,
			`server uptime: ${formatUptime(systemUptime() * 1000)}`,
			(latency !== null) ? `twitch latency: ${latency}ms` : null,
			`memory: ${memory}MiB`,
			`channels: ${channels}`,
			`irc: ${ircReader.status().connections} · ps: ${pubsub.status().connections}`,
			`commit: ${getCommit()}`,
			`node: ${process.version}`
		].filter(Boolean);

		return {
			reply: `AlienDance 🏓 @${context.displayName}, ${parts.join(" · ")}`
		};
	},
	Dynamic_Description: null
});
