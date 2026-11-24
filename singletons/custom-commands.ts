import { randomUUID } from "node:crypto";
import { SupiDate } from "supi-core";
import { Command } from "../classes/command.ts";
import type { Channel } from "../classes/channel.ts";
import { resolveVariables } from "../utils/variables.ts";

// Custom Commands pro Channel (Tabelle Custom_Command), aus sb-v2s singletons/custom-commands.ts. Ein Eintrag wird
// zu einem echten Command-Objekt und laeuft durch dieselbe Maschine wie eingebaute (Rechte, Cooldown, Filter).
// Namen stehen mit "!" in der Tabelle ("!discord") und sind ueber "!discord" wie ueber den Prefix erreichbar.

export type CustomCommandRow = {
	ID: number;
	UUID: string;
	Channel: number;
	Name: string;
	Response: string;
	Cooldown: number;
	Mod_Only: boolean;
	Reply: boolean;
	Online_Only: boolean;
	Offline_Only: boolean;
	Created: SupiDate | null;
	Modified: SupiDate | null;
};
export type CustomCommandOptions = Partial<Pick<CustomCommandRow, "Cooldown" | "Mod_Only" | "Reply" | "Online_Only" | "Offline_Only">>;

const CACHE_TTL = 60_000;
// Lange Antworten (z. B. {live_list}) auf mehrere Nachrichten statt eine abgeschnittene (ninou2, 22.11.2026)
const MESSAGE_LIMIT = 480;
const MESSAGE_GAP_MS = 1_200;
const TEMPLATE_ONLY = new Set(["!raidping", "!raidreminder"]);
const cache = new Map<number, { rows: Map<string, CustomCommandRow>; at: number; }>();

export const list = async (channel: Channel) => await core.Query.getRecordset<CustomCommandRow[]>(rs => rs
	.select("ID", "UUID", "Channel", "Name", "Response", "Cooldown", "Mod_Only", "Reply", "Online_Only", "Offline_Only", "Created", "Modified")
	.from("selfbot2_data", "Custom_Command")
	.where("Channel = %n", channel.ID)
	.orderBy("Name ASC")
);

/** Kurz gecacht - sb-v2s Vorgaenger fragte pro Nachricht die DB */
const getChannelCommands = async (channel: Channel) => {
	const cached = cache.get(channel.ID);
	if (cached && Date.now() - cached.at < CACHE_TTL) {
		return cached.rows;
	}

	try {
		const rows = new Map((await list(channel)).map(i => [i.Name.toLowerCase(), i]));
		cache.set(channel.ID, { rows, at: Date.now() });
		return rows;
	}
	catch (e) {
		console.warn(`[custom-commands] DB-Fehler fuer #${channel.Name}`, e);
		return cached?.rows ?? new Map<string, CustomCommandRow>();
	}
};

export const invalidate = (channel: Channel) => {
	cache.delete(channel.ID);
};

export const get = async (channel: Channel, name: string) => (await getChannelCommands(channel)).get(name.toLowerCase()) ?? null;

/** Ersetzt {user} und {channel} */
export const formatResponse = (response: string, userName: string, channelName: string) => response
	.replaceAll(/\{user\}/gi, `@${userName}`)
	.replaceAll(/\{channel\}/gi, channelName);

/**
 * Lange Liste auf mehrere Chat-Nachrichten verteilen: erste mit head, Eintraege mit sep getrennt, keine Nachricht laenger
 * als limit, kein Eintrag wird zerschnitten
 */
export const chunkMessages = (head: string, items: readonly string[], sep: string, limit: number) => {
	const messages: string[] = [];
	let current = head;
	let empty = true;
	for (const item of items) {
		const next = (empty) ? `${current}${item}` : `${current}${sep}${item}`;
		if (next.length > limit && !empty) {
			messages.push(current);
			current = item;
		}
		else {
			current = next;
		}
		empty = false;
	}

	messages.push(current);
	return messages;
};

/** Antwort in Nachrichten bis MESSAGE_LIMIT teilen, an " // " (falls vorhanden) sonst an Leerzeichen; nichts wird zerschnitten */
export const splitMessages = (text: string, limit = MESSAGE_LIMIT) => {
	if (text.length <= limit) {
		return [text];
	}

	const sep = (text.includes(" // ")) ? " // " : " ";
	return chunkMessages("", text.split(sep), sep, limit);
};

/** Command-Objekt fuer einen Aufruf ("discord" oder "!discord"), sonst null */
export const resolve = async (channel: Channel, invocation: string): Promise<Command | null> => {
	const rows = await getChannelCommands(channel);
	const name = invocation.toLowerCase();
	const row = rows.get(name) ?? rows.get(`!${name}`);
	// Vorlagen fuer den raid-notifier ({users}, {seconds}), im Chat nicht abrufbar
	if (!row || TEMPLATE_ONLY.has(row.Name.toLowerCase())) {
		return null;
	}

	return new Command({
		// Eigener Namensraum, damit Cooldowns nicht mit eingebauten Commands kollidieren
		Name: `custom:${channel.ID}:${row.Name.replace(/^!/, "")}`,
		Aliases: [],
		Description: `Custom command of #${channel.Name}`,
		Usage: null,
		Cooldown: row.Cooldown * 1000,
		Flags: (row.Mod_Only) ? ["mod"] : [],
		Params: [],
		Whitelist_Response: null,
		Code: async function customCommand (context, ...args) {
			// In sb-v2s Vorgaenger gespeichert und angezeigt, aber nie geprueft - hier durchgesetzt
			if (row.Online_Only || row.Offline_Only) {
				const live = await channel.isLive();
				if ((row.Online_Only && live === false) || (row.Offline_Only && live === true)) {
					return { success: false, reply: null };
				}
			}

			// {user}/{channel} zuerst, dann Bedingungen und Variablen ({si_*}, {u_*}, {arg1}, ...) mit den Woertern nach dem Command
			const response = await resolveVariables(formatResponse(row.Response, context.user.Name, channel.Name), args, {
				channel: channel.Name,
				twitchId: channel.Specific_ID,
				sender: { name: context.user.Name }
			});
			const messages = splitMessages((row.Reply) ? `@${context.user.Name}, ${response}` : response);
			if (messages.length === 1) {
				return { reply: messages[0] };
			}

			for (const [i, text] of messages.entries()) {
				if (i > 0) {
					await new Promise(resolve => setTimeout(resolve, MESSAGE_GAP_MS));
				}
				await channel.send(text);
			}

			return { success: true, reply: null };
		},
		Dynamic_Description: null
	});
};

export const add = async (channel: Channel, name: string, response: string, options: CustomCommandOptions) => {
	const uuid = randomUUID();
	const row = await core.Query.getRow("selfbot2_data", "Custom_Command");
	row.setValues({ UUID: uuid, Channel: channel.ID, Name: name.toLowerCase(), Response: response, ...options });
	await row.save({ skipLoad: true });
	invalidate(channel);
	return uuid;
};

/** Antwort und Optionen aendern; mit newName (mit "!") wird der Command umbenannt (ninou2, 14.11.2026) */
export const edit = async (existing: CustomCommandRow, response: string, options: CustomCommandOptions, newName: string | null = null) => {
	const row = await core.Query.getRow("selfbot2_data", "Custom_Command");
	await row.load(existing.ID);
	row.setValues({ Response: response, Modified: new SupiDate(), ...((newName) ? { Name: newName.toLowerCase() } : {}), ...options });
	await row.save({ skipLoad: true });
	cache.delete(existing.Channel);
};

export const remove = async (existing: CustomCommandRow) => {
	const row = await core.Query.getRow("selfbot2_data", "Custom_Command");
	await row.load(existing.ID);
	await row.delete();
	cache.delete(existing.Channel);
};

/** Fuer "sb js sb.modules.customCommands.resolveVariables(...)" */
export { resolveVariables } from "../utils/variables.ts";
