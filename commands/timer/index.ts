import type { Channel } from "../../classes/channel.ts";
import { declare } from "../../classes/command.ts";
import * as timers from "../../singletons/timers.ts";
import { getConfig } from "../../config.ts";
import { uploadList } from "../../utils/haste.ts";
import {
	MAX_MESSAGE_LENGTH, MAX_TIMERS_PER_CHANNEL, formatInterval, parseAddArguments, parseTimerInterval, timerMode, timerName
} from "../../utils/timers.ts";

/**
 * Wiederkehrende Nachrichten pro Channel (alexmoderat, 31.10.2026: "ja wir sollten mal timer adden"; Anlass ninou2: Promo-Text
 * "each 4/6 hours"). Schreibweise und Antworten wie bei fookstees Bot, dazu channel: fuer einen anderen Channel:
 *   addtimer interval:1s message:text | addtimer i:1s text | addtimer 1s text      ->  "timer created successfully. (name:1a026a85)"
 *   deltimer name:1a026a85                                                          ->  "removed timer. (ID: <UUID>)"
 * Standardmaessig nur, solange der Stream live ist; offline:true = immer, onlyoffline:true = nur offline (ninou2, DeepDankDungeonBot:
 * "+ed" nur offline), whenlive:<channel> = nur wenn dieser andere Channel live ist, sync:<name> = Timer gleichen Namens (auch in
 * anderen Channels) teilen sich das Intervall. Versand in crons/timers.
 */
const MAX_INLINE = 350;
const PREVIEW_LENGTH = 40;

const modeText = (timer: timers.TimerRow) => {
	const other = (timer.Live_Channel) ? sb.Channel.get(timer.Live_Channel) : null;
	const sync = (timer.Sync_Group) ? `, synced "${timer.Sync_Group}"` : "";
	return `${timerMode(timer)}${(timer.Live_Channel) ? `, when #${other?.Name ?? timer.Live_Channel} is live` : ""}${sync}`;
};

const describe = (timer: timers.TimerRow) => {
	const preview = (timer.Message.length > PREVIEW_LENGTH) ? `${timer.Message.slice(0, PREVIEW_LENGTH)}…` : timer.Message;
	const flags = [modeText(timer), ...((timer.Enabled) ? [] : ["off"])];
	return `name:${timerName(timer.UUID)} every ${formatInterval(timer.Interval_Seconds)} (${flags.join(", ")}): ${preview}`;
};

type Resolved<T> = { value: T; error?: undefined; } | { error: string; value?: undefined; };

/** sync:<name> -> Name, null = loeschen */
const resolveSync = (value: string): Resolved<string | null> => {
	const name = value.trim().toLowerCase();
	if (["", "none", "off", "false", "-"].includes(name)) {
		return { value: null };
	}

	return (/^[a-z0-9_-]{1,30}$/.test(name)) ? { value: name } : { error: "sync name: 1-30 letters, digits, - or _ (e.g. sync:ed)." };
};

/** whenlive:<channel> -> Channel-ID, null = loeschen */
const resolveWhenLive = (value: string): Resolved<number | null> => {
	const name = value.trim().toLowerCase().replace(/^[@#]/, "");
	if (["", "none", "off", "false", "-"].includes(name)) {
		return { value: null };
	}

	const channel = sb.Channel.get(name, sb.Platform.getAsserted("twitch"));
	return (channel) ? { value: channel.ID } : { error: `#${name} isn't a channel of the bot, so I can't see when it's live.` };
};

export default declare({
	Name: "timer",
	Aliases: ["addtimer", "deltimer", "timers", "listtimers"],
	Cooldown: 3000,
	Description: "Posts a message in a channel every X time (by default only while the stream is live).",
	Usage: "addtimer <interval> <text> | addtimer interval:4h message:<text> | addtimer i:4h <text> [channel:name] [offline:true | onlyoffline:true] [whenlive:channel] [sync:name] | deltimer name:<name> | timers | timer on|off|edit <name>",
	Flags: ["mod"],
	Params: [
		{ name: "interval", type: "string" },
		{ name: "i", type: "string" },
		{ name: "message", type: "string" },
		{ name: "name", type: "string" },
		{ name: "channel", type: "string" },
		{ name: "offline", type: "boolean" },
		{ name: "onlyoffline", type: "boolean" },
		{ name: "whenlive", type: "string" },
		{ name: "sync", type: "string" }
	],
	Whitelist_Response: null,
	Code: async function timer (context, ...args) {
		const display = context.displayName;
		const p = context.params;
		const prefix = `${context.usedPrefix}${context.invocation}`;

		// Ziel-Channel: der aktuelle, oder per channel: ein anderer (dann nur Administratoren)
		let channel: Channel | null = context.channel;
		if (p.channel !== undefined) {
			const name = p.channel.replace(/^[@#]+/, "").toLowerCase();
			const other = sb.Channel.get(name, sb.Platform.getAsserted("twitch"));
			if (!other) {
				return { success: false, reply: `@${display}, I'm not in #${name}.` };
			}
			else if (other.ID !== context.channel?.ID && !(await context.getUserPermissions()).administrator) {
				return { success: false, reply: `@${display}, only administrators can use channel: for another channel.` };
			}

			channel = other;
		}
		if (!channel) {
			return { success: false, reply: `@${display}, this only works in a channel - or add channel:<name>.` };
		}

		const invocation = context.invocation;
		let action = "list";
		let rest = args;
		if (invocation === "addtimer") {
			action = "add";
		}
		else if (invocation === "deltimer") {
			action = "remove";
		}
		else if (invocation === "timer") {
			action = (args[0]?.toLowerCase() ?? "list");
			rest = args.slice(1);
		}

		const all = await timers.list(channel);
		if (action === "list") {
			if (all.length === 0) {
				return { reply: `@${display}, no timers in #${channel.Name}.` };
			}

			const text = all.map(describe).join(" · ");
			if (text.length <= MAX_INLINE) {
				return { reply: `@${display}, ${all.length} timer(s) in #${channel.Name}: ${text}` };
			}

			const link = await uploadList(`Timers in #${channel.Name}`, all.map(i => `${describe({ ...i, Message: "" })}${i.Message}`));
			return { reply: `@${display}, ${all.length} timers in #${channel.Name}: ${link}` };
		}

		if (action === "add") {
			const minSeconds = getConfig().values.timers.minIntervalSeconds;
			const { interval, message } = parseAddArguments(rest, { interval: p.interval, i: p.i, message: p.message });
			const ms = (interval) ? parseTimerInterval(interval, minSeconds) : null;
			if (!ms || !message) {
				return { success: false, reply: `@${display}, Usage: ${prefix} <interval (min ${formatInterval(minSeconds)}, max 7d), e.g. 4h> <text> [channel:name] [offline:true | onlyoffline:true] [whenlive:channel] [sync:name]` };
			}
			else if (message.length > MAX_MESSAGE_LENGTH) {
				return { success: false, reply: `@${display}, the text is too long (max ${MAX_MESSAGE_LENGTH} characters).` };
			}
			else if (all.length >= MAX_TIMERS_PER_CHANNEL) {
				return { success: false, reply: `@${display}, #${channel.Name} already has ${MAX_TIMERS_PER_CHANNEL} timers, remove one first.` };
			}

			let liveChannel: number | null = null;
			if (p.whenlive !== undefined) {
				const resolved = resolveWhenLive(p.whenlive);
				if (resolved.error) {
					return { success: false, reply: `@${display}, ${resolved.error}` };
				}
				liveChannel = resolved.value ?? null;
			}
			let syncGroup: string | null = null;
			if (p.sync !== undefined) {
				const resolved = resolveSync(p.sync);
				if (resolved.error) {
					return { success: false, reply: `@${display}, ${resolved.error}` };
				}
				syncGroup = resolved.value ?? null;
			}

			const offlineOnly = (p.onlyoffline === true);
			const created = await timers.add(channel, {
				message,
				intervalSeconds: Math.round(ms / 1000),
				onlineOnly: !offlineOnly && p.offline !== true,
				offlineOnly,
				liveChannel,
				syncGroup,
				createdBy: context.user.Name
			});
			return { reply: `@${display}, timer created successfully. (name:${timerName(created.uuid)})` };
		}

		if (!["remove", "delete", "del", "on", "off", "edit"].includes(action)) {
			return { success: false, reply: `@${display}, Usage: ${context.usedPrefix}addtimer … | ${context.usedPrefix}deltimer name:<name> | ${context.usedPrefix}timers | ${context.usedPrefix}timer on|off|edit <name>` };
		}

		// Name per name:, sonst das erste Wort
		const key = p.name ?? rest[0] ?? "";
		const existing = timers.find(all, key);
		if (!existing) {
			return { success: false, reply: `@${display}, no timer "${key}" in #${channel.Name}. See: ${context.usedPrefix}timers` };
		}

		if (action === "remove" || action === "delete" || action === "del") {
			await timers.remove(existing);
			return { reply: `@${display}, removed timer. (ID: ${existing.UUID})` };
		}
		else if (action === "on" || action === "off") {
			await timers.update(existing, { Enabled: action === "on" });
			return { reply: `@${display}, timer name:${timerName(existing.UUID)} is now ${action}.` };
		}

		// edit: neues Intervall per interval:/i:, neuer Text per message: oder als Rest, Bedingungen wie bei addtimer
		const values: timers.TimerValues = {};
		const intervalText = p.interval ?? p.i;
		if (intervalText !== undefined) {
			const ms = parseTimerInterval(intervalText, getConfig().values.timers.minIntervalSeconds);
			if (!ms) {
				return { success: false, reply: `@${display}, invalid interval, use e.g. interval:4h.` };
			}
			values.Interval_Seconds = Math.round(ms / 1000);
		}
		if (p.offline !== undefined) {
			values.Online_Only = !p.offline;
			values.Offline_Only = false;
		}
		if (p.onlyoffline !== undefined) {
			values.Offline_Only = p.onlyoffline;
			values.Online_Only = (p.onlyoffline) ? false : (values.Online_Only ?? existing.Online_Only);
		}
		if (p.whenlive !== undefined) {
			const resolved = resolveWhenLive(p.whenlive);
			if (resolved.error) {
				return { success: false, reply: `@${display}, ${resolved.error}` };
			}
			values.Live_Channel = resolved.value ?? null;
		}
		if (p.sync !== undefined) {
			const resolved = resolveSync(p.sync);
			if (resolved.error) {
				return { success: false, reply: `@${display}, ${resolved.error}` };
			}
			values.Sync_Group = resolved.value ?? null;
		}

		const message = (p.message ?? rest.slice((p.name === undefined) ? 1 : 0).join(" ")).trim();
		if (message.length > MAX_MESSAGE_LENGTH) {
			return { success: false, reply: `@${display}, the text is too long (max ${MAX_MESSAGE_LENGTH} characters).` };
		}
		else if (message) {
			values.Message = message;
		}

		if (Object.keys(values).length === 0) {
			return { success: false, reply: `@${display}, Usage: ${context.usedPrefix}timer edit <name> [interval:4h] [offline:true | onlyoffline:true] [whenlive:channel|none] [sync:name|none] [message:new text]` };
		}

		await timers.update(existing, values);
		return { reply: `@${display}, timer name:${timerName(existing.UUID)} updated: ${describe({ ...existing, ...values })}` };
	},
	Dynamic_Description: null
});
