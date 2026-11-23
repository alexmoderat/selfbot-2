import { randomUUID } from "node:crypto";
import type { SupiDate } from "supi-core";
import type { Channel } from "../classes/channel.ts";

// Trigger-Commands (Tabelle Trigger_Command), aus sb-v2s singletons/trigger-commands.ts: Muster, die beim Auftreten
// im Chat eine Antwort ausloesen. Hier Cache, Cooldowns und Verwaltung; Ausfuehrung im Chat-Modul trigger-commands.

export type TriggerCommandRow = {
	ID: number;
	UUID: string;
	Channel: number;
	Pattern: string;
	Response: string;
	Cooldown: number;
	Mod_Only: boolean;
	Online_Only: boolean;
	Offline_Only: boolean;
	Reply: boolean;
	Whitelist: string | null;
	Global_Cooldown: boolean;
	Created: SupiDate;
};
export type TriggerCommandOptions = Partial<Omit<TriggerCommandRow, "ID" | "UUID" | "Channel" | "Pattern" | "Response" | "Created">>;

const CACHE_TTL = 60_000;
const cache = new Map<number, { rows: TriggerCommandRow[]; at: number; }>();
const cooldowns = new Map<string, number>();

export const list = async (channelId: number) => await core.Query.getRecordset<TriggerCommandRow[]>(rs => rs
	.select("*")
	.from("selfbot2_data", "Trigger_Command")
	.where("Channel = %n", channelId)
	.orderBy("Created ASC")
);

export const getForChannel = async (channel: Channel) => {
	const cached = cache.get(channel.ID);
	if (cached && Date.now() - cached.at < CACHE_TTL) {
		return cached.rows;
	}

	try {
		const rows = await list(channel.ID);
		cache.set(channel.ID, { rows, at: Date.now() });
		return rows;
	}
	catch (e) {
		console.warn(`[trigger-commands] #${channel.Name} nicht ladbar`, e);
		return cached?.rows ?? [];
	}
};

export const invalidate = (channelId: number) => {
	cache.delete(channelId);
};

/** Whitelist als ID-Liste */
export const parseWhitelist = (raw: string | null): string[] => {
	if (!raw) {
		return [];
	}

	try {
		const value = JSON.parse(raw) as unknown;
		return (Array.isArray(value)) ? value.map(String) : [];
	}
	catch {
		return [];
	}
};

/** true = noch im Cooldown; sonst wird er gesetzt. key = User-ID, Login oder "*" (globaler Cooldown) */
export const onCooldown = (channelId: number, triggerId: number, key: string, seconds: number, now: number = Date.now()) => {
	if (!seconds) {
		return false;
	}

	const cooldownKey = `${channelId}:${triggerId}:${key}`;
	if (now - (cooldowns.get(cooldownKey) ?? 0) < seconds * 1000) {
		return true;
	}

	cooldowns.set(cooldownKey, now);
	if (cooldowns.size > 10_000) {
		cooldowns.clear();
	}
	return false;
};

const escapeRegex = (input: string) => input.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * trigger:/pattern/flags -> echtes Regex (Flags abgeschnitten, beim Ausfuehren gilt immer "i"; alexmoderat, 13.10.2026:
 * "/^test$/i" wurde frueher woertlich gespeichert). trigger:wort -> escaped, als Teilstring gesucht; exact:true
 * verankert zusaetzlich ^...$ fuer den "komplette Nachricht"-Fall ("kannst du es vllt auch ohne regex machen").
 */
export const parseTrigger = (raw: string | undefined, exact: boolean) => {
	if (!raw) {
		return null;
	}

	const match = raw.match(/^\/(.+)\/[a-z]*$/i);
	if (match) {
		return match[1];
	}

	const escaped = escapeRegex(raw);
	return (exact) ? `^${escaped}$` : escaped;
};

export const add = async (channel: Channel, trigger: string, response: string, options: TriggerCommandOptions) => {
	const uuid = randomUUID();
	const row = await core.Query.getRow("selfbot2_data", "Trigger_Command");
	row.setValues({ UUID: uuid, Channel: channel.ID, Pattern: trigger, Response: response, ...options });
	await row.save({ skipLoad: true });
	invalidate(channel.ID);
	return uuid;
};

/** Per UUID(-Anfang); liefert die volle UUID oder null */
export const removeByPrefix = async (channel: Channel, prefix: string) => {
	const rows = (await list(channel.ID)).filter(i => i.UUID.startsWith(prefix));
	if (rows.length !== 1) {
		return null;
	}

	const row = await core.Query.getRow("selfbot2_data", "Trigger_Command");
	await row.load(rows[0].ID);
	await row.delete();
	invalidate(channel.ID);
	return rows[0].UUID;
};
