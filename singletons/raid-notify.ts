import { SupiDate } from "supi-core";

import type { Channel } from "../classes/channel.ts";
import { logger } from "./logger.ts";
import {
	MAX_LEAD_S, MAX_ITEMS, clampLead, defaultText, legacyItems, newItem, normalizeItem, raidPingMessages, testSchedule,
	type RaidConfig, type RaidItem
} from "../utils/raid-notify.ts";

/**
 * Raid Notify: Konfiguration je Channel (Channel-Daten "raidNotify"), Versand bei einer Raid-Ankuendigung, Ergebnis
 * weitergeben und Probelauf aus dem Dashboard. Aus dem Live-Bot (clients/modules/chat/raid-notifier.js).
 */
const TEST_COOLDOWN_MS = 30_000;
const TEST_GAP_MS = 1_200;
const lastTest = new Map<number, number>();

export { MAX_ITEMS, MAX_LEAD_S };

export const getSubscribers = async () => {
	const rows = await core.Query.getRecordset<{ Channel: number; User_Alias: number; }[]>(rs => rs
		.select("Channel", "User_Alias")
		.from("selfbot2_data", "Raid_Subscriber")
	);

	const result = new Map<number, string[]>();
	for (const row of rows) {
		const user = await sb.User.get(row.User_Alias);
		if (user) {
			result.set(row.Channel, [...(result.get(row.Channel) ?? []), user.Name]);
		}
	}

	return result;
};

export const getConfig = async (channel: Channel): Promise<Required<RaidConfig>> => {
	const data = await channel.getDataProperty("raidNotify") as (Partial<RaidConfig> & { seconds?: unknown; }) | null;
	if (data && Array.isArray(data.items)) {
		return { enabled: data.enabled === true, items: data.items.map(normalizeItem), uses: data.uses ?? {} };
	}

	if (data?.enabled === true) {
		return await saveConfig(channel, true, legacyItems(data.seconds, channel.Name), {});
	}

	return { enabled: false, items: [], uses: {} };
};

const saveConfig = async (channel: Channel, enabled: boolean, items: RaidItem[], uses?: Record<string, number>): Promise<Required<RaidConfig>> => {
	const current = (uses === undefined) ? (await channel.getDataProperty("raidNotify"))?.uses ?? {} : uses;
	await channel.setDataProperty("raidNotify", { enabled, items, uses: current });
	return { enabled, items, uses: current };
};

/** Raid Notify ein-/ausschalten; beim Einschalten ohne aktive Eintraege entsteht der Standard-Eintrag (120 s) */
export const setEnabled = async (channel: Channel, want: boolean) => {
	const config = await getConfig(channel);
	if (!want) {
		return await saveConfig(channel, false, config.items);
	}

	return (config.items.some(i => i.on))
		? await saveConfig(channel, true, config.items)
		: await saveConfig(channel, true, [newItem(1, MAX_LEAD_S)]);
};

/** Eintraege aendern; sind danach alle aus (oder keiner mehr da), schaltet sich Raid Notify selbst aus */
export const updateItems = async (channel: Channel, change: (items: RaidItem[]) => RaidItem[]) => {
	const config = await getConfig(channel);
	const items = change(config.items.slice()).map(normalizeItem);
	return await saveConfig(channel, items.some(i => i.on), items);
};

const bumpUses = async (channel: Channel, seconds: number) => {
	const data = await channel.getDataProperty("raidNotify");
	if (!data) {
		return;
	}

	const uses = { ...data.uses };
	uses[String(seconds)] = (uses[String(seconds)] ?? 0) + 1;
	await channel.setDataProperty("raidNotify", { ...data, uses });
};

let selfAlias: number | null = null;
/** Jede Benachrichtigung (pro Channel) als Aufruf von !raidping / !raidreminder zaehlen, damit die Custom-Commands-Seite die echte Zahl zeigt */
const countPost = async (channel: Channel, reminder: boolean, text: string) => {
	try {
		selfAlias ??= (await sb.User.getOrCreate(channel.Platform.selfName)).ID;
		logger.logCommandExecution({
			User_Alias: selfAlias,
			Command: `custom:${channel.ID}:${(reminder) ? "raidreminder" : "raidping"}`,
			Platform: channel.Platform.ID,
			Executed: new SupiDate(),
			Channel: channel.ID,
			Success: true,
			Invocation: (reminder) ? "raidreminder" : "raidping",
			Arguments: null,
			Result: text,
			Execution_Time: null
		});
	}
	catch (e) {
		console.warn("[raid-notifier] Zaehlen fehlgeschlagen", e);
	}
};

const pingChannel = async (channel: Channel, users: readonly string[], item: RaidItem) => {
	const template = item.text ?? defaultText(item.seconds);
	const reminder = item.seconds < MAX_LEAD_S;
	const texts = raidPingMessages(users, template, item.seconds);
	for (const text of texts) {
		for (let i = 0; i < item.times; i++) {
			await channel.send(text).catch(() => {});
		}
	}

	// Eine Benachrichtigung zaehlt einmal, egal wie oft sie wegen x2-x5 oder mehrerer Namenslisten gepostet wird
	if (texts.length > 0) {
		await countPost(channel, reminder, texts[0]);
		await bumpUses(channel, item.seconds).catch((e: unknown) => console.warn("[raid-notifier] Zaehler", e));
	}

	return texts.length;
};

/**
 * Alle Benachrichtigungen aller Channels mit eingeschaltetem Raid Notify: jede zu "Dauer minus ihre Sekunden" nach der
 * Ankuendigung, die mit seconds >= Dauer sofort (groesste Zeit zuerst). Unbekannte Dauer (0): nur die 120-s-Eintraege.
 */
export const runRaid = async (subscribers: Map<number, string[]>, duration: number) => {
	let batches = 0;
	for (const [channelId, users] of subscribers) {
		const channel = sb.Channel.get(channelId);
		if (!channel || channel.Mode === "Inactive") {
			continue;
		}

		const config = await getConfig(channel);
		if (!config.enabled) {
			continue;
		}

		const items = config.items.filter(i => i.on).sort((a, b) => b.seconds - a.seconds);
		for (const item of items) {
			if (item.seconds >= (duration || MAX_LEAD_S)) {
				batches += await pingChannel(channel, users, item);
			}
			else if (duration > 0) {
				setTimeout(() => {
					void pingChannel(channel, users, item).catch((e: unknown) => console.warn("[raid-notifier] Erinnerung", e));
				}, (duration - item.seconds) * 1000);
			}
		}
	}

	return batches;
};

/** Ergebnis der Raid in Live-Channels weitergeben (DeepDankDungeonBot schweigt, wenn der Streamer live ist) */
export const relayResult = async (text: string, seenChannelIds: ReadonlySet<number>) => {
	const subscribers = await getSubscribers();
	let relayed = 0;
	for (const channelId of subscribers.keys()) {
		const channel = sb.Channel.get(channelId);
		if (!channel || channel.Mode === "Inactive" || seenChannelIds.has(channel.ID)) {
			continue;
		}

		if ((await channel.isLive().catch(() => null)) !== true || !(await getConfig(channel)).enabled) {
			continue;
		}

		await channel.send(text).catch(() => {});
		relayed++;
	}

	return relayed;
};

/**
 * Probelauf aus dem Dashboard: alle eingeschalteten Benachrichtigungen in den eigenen Channel, nur der Testende wird
 * erwaehnt, in echter Zeit wie ein Raid mit 120 s Countdown, ohne den Zaehler zu erhoehen. Sperre bis 30 s nach dem Ende.
 */
export const sendTest = async (channel: Channel, username: string): Promise<{ error: string; } | { sent: number; durationS: number; raidStartS: number; }> => {
	const wait = (lastTest.get(channel.ID) ?? 0) + TEST_COOLDOWN_MS - Date.now();
	if (wait > 0) {
		return { error: `Please wait ${Math.ceil(wait / 1000)}s before the next test.` };
	}

	const config = await getConfig(channel);
	const schedule = testSchedule(config.items);
	if (schedule.length === 0) {
		return { error: "No active raid notification to test." };
	}

	const lastDelay = Math.max(...schedule.map(s => s.delayMs));
	lastTest.set(channel.ID, Date.now() + lastDelay);

	const sendItem = async (item: RaidItem) => {
		const [text] = raidPingMessages([username], item.text ?? defaultText(item.seconds), item.seconds);
		for (let i = 0; i < item.times; i++) {
			if (i > 0) {
				await new Promise(resolve => setTimeout(resolve, TEST_GAP_MS));
			}
			await channel.send(text).catch(() => {});
		}
	};

	let sent = 0;
	for (const { item, delayMs } of schedule) {
		sent += item.times;
		setTimeout(() => {
			void sendItem(item).catch((e: unknown) => console.warn("[raid-notifier] Test", e));
		}, delayMs);
	}

	return { sent, durationS: Math.round(lastDelay / 1000), raidStartS: MAX_LEAD_S };
};

export { clampLead };
