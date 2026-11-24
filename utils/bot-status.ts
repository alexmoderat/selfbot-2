/**
 * Bot-Status als Variablen fuer Custom Commands und Timer (alexmoderat, 24.11.2026: "Kann ich das nachher als custom cmd
 * und timer machen"): {bot_uptime} {bot_memory} {bot_joined} {bot_live} {bot_irc} {bot_ps}.
 * Beispiel: uptime: {bot_uptime} | memory: {bot_memory} | joined: {bot_joined} ({bot_live} live) | irc: {bot_irc} | ps: {bot_ps}
 */
import { registerVariable } from "./variables.ts";

export const formatUptime = (seconds: number) => {
	const s = Math.floor(seconds);
	const d = Math.floor(s / 86400);
	const h = Math.floor((s % 86400) / 3600);
	const m = Math.floor((s % 3600) / 60);
	return [(d) ? `${d}d` : "", (d || h) ? `${h}h` : "", (d || h || m) ? `${m}m` : "", `${s % 60}s`].filter(Boolean).join(" ");
};

export const formatMemory = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(2)}MiB`;

export type StatusSources = {
	irc: () => { joined: number; connections: number; };
	pubsub: () => { connections: number; };
	live: () => number;
};

export const registerBotStatusVariables = (sources: StatusSources) => {
	registerVariable("bot_uptime", async () => formatUptime(process.uptime()));
	registerVariable("bot_memory", async () => formatMemory(process.memoryUsage().rss));
	registerVariable("bot_joined", async () => String(sources.irc().joined));
	registerVariable("bot_live", async () => String(sources.live()));
	registerVariable("bot_irc", async () => String(sources.irc().connections));
	registerVariable("bot_ps", async () => String(sources.pubsub().connections));
};
