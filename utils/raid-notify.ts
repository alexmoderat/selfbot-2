import { cleanTimes } from "./tweet-notify.ts";

/**
 * Raid Notify (reine Teile, aus dem Live-Bot): Benachrichtigungen je Channel mit eigenem Schalter, Zeitpunkt
 * (-30 bis 120 s vor Start, negativ = nach dem Start), Text (null = Standardtext) und Anzahl (x1-x5).
 * Gespeichert in den Channel-Daten "raidNotify": { enabled, items: [{ id, on, seconds, text, times }], uses }.
 */
export const ANNOUNCER_ID = "883453487";
export const RAID_PATTERN = /A Raid Event at Level/i;
export const DURATION_PATTERN = /will begin in (\d+) seconds/i;
export const RESULT_PATTERN = /users (?:beat|failed to beat) the raid level/i;
export const BATCH_SIZE = 10; // Twitch mag keine zu langen Mention-Listen
export const DEDUP_TTL_MS = 60_000;
export const REMINDER_LEAD_S = 20;
export const MIN_LEAD_S = -30;
export const MAX_LEAD_S = 120;
export const MAX_ITEMS = 10;
export const RAID_TEXT_MAX = 400;
// Standardtext (ninou2, 14.11.2026): immer mit der eingestellten Zeit am Ende
export const DEFAULT_RAID_MESSAGE = "{users} ⚡ Raid is happening! Type +join to join! {seconds} seconds! ⚡";

export type RaidItem = { id: number; on: boolean; seconds: number; text: string | null; times: number; };
export type RaidConfig = { enabled: boolean; items: RaidItem[]; uses?: Record<string, number>; };

export const clampLead = (value: unknown) => {
	const n = Number.parseInt(String(value ?? REMINDER_LEAD_S), 10);
	return (Number.isNaN(n)) ? REMINDER_LEAD_S : Math.min(MAX_LEAD_S, Math.max(MIN_LEAD_S, n));
};

export const newItem = (id: number, seconds = REMINDER_LEAD_S): RaidItem => ({ id, on: true, seconds: clampLead(seconds), text: null, times: 1 });

export const normalizeItem = (i: Partial<RaidItem>): RaidItem => ({
	id: Number(i.id),
	on: i.on === true,
	seconds: clampLead(i.seconds),
	text: (typeof i.text === "string" && i.text.trim()) ? i.text : null,
	times: cleanTimes(i.times)
});

export const defaultText = (_seconds?: number) => DEFAULT_RAID_MESSAGE;

export const formatRaidText = (template: string, users: readonly string[], seconds: number) => (
	template.replaceAll(/\{users\}/gi, users.map(u => `@${u}`).join(" ")).replaceAll(/\{seconds\}/gi, String(seconds))
);

export const raidPingMessages = (users: readonly string[], template: string, seconds = REMINDER_LEAD_S) => {
	const messages: string[] = [];
	for (let i = 0; i < users.length; i += BATCH_SIZE) {
		messages.push(formatRaidText(template, users.slice(i, i + BATCH_SIZE), seconds));
	}
	return messages;
};

/** Text eines Eintrags aus dem Dashboard: Zeilenumbrueche raus, gekuerzt, leer = Standardtext (null) */
export const cleanItemText = (text: unknown) => (typeof text === "string")
	? (text.replaceAll(/[\r\n]+/g, " ").trim().slice(0, RAID_TEXT_MAX) || null)
	: null;

/** Wann (ms nach dem Klick) jede Benachrichtigung im Test kommt: wie bei einem echten Raid "Dauer minus ihre Sekunden" */
export const testSchedule = (items: readonly RaidItem[], duration = MAX_LEAD_S) => items
	.filter(i => i.on)
	.sort((a, b) => b.seconds - a.seconds)
	.map(item => ({ item, delayMs: Math.max(0, duration - item.seconds) * 1000 }));

// DDDB haengt unsichtbare Zeichen (U+E0000 u. a.) an, die nicht mitkopiert werden sollen
export const cleanResultText = (text: string) => text.replaceAll(/[\u{E0000}-\u{E007F}͏​-‍⁠﻿]/gu, "").trim();

/** Alte Einstellung (Ping/Erinnerung mit "seconds") einmalig in die Liste uebernehmen */
export const legacyItems = (seconds: unknown, channelName: string): RaidItem[] => {
	const times = (channelName === "ninou2") ? 2 : 1;
	return [
		{ id: 1, on: true, seconds: MAX_LEAD_S, text: null, times },
		{ id: 2, on: true, seconds: clampLead(seconds), text: null, times }
	].map(normalizeItem);
};
