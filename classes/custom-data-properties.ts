import { SupiError } from "supi-core";

import type { CommandLevelOverrides } from "../utils/command-levels.ts";

// Erweiterbare Eigenschaften fuer User und Channel (User_Alias_Data / Channel_Data),
// wie Supibots classes/custom-data-properties.ts: jede Eigenschaft ist hier mit Typ deklariert,
// unbekannte Namen werden abgelehnt. Neue Features ergaenzen ihre Schalter hier.

type PropertyType = "boolean" | "string" | "number" | "object";
export const userDataSchema = {
	administrator: "boolean",
	// set location: { formatted, placeID, components, hidden, coordinates: { lat, lng } } (wie Supibot)
	location: "object",
	// !uts: Zeitzone als Eingabe ("UTC+1", "CET"), wird bei jeder Abfrage neu ausgewertet
	timezone: "string",
	// Dashboard: eigene Reihenfolge der Seitenleiste (ninou2, 07.11.2026: "customize all the side bar ... related to the user log data")
	dashboardSidebar: "object"
} as const satisfies Record<string, PropertyType>;

export const channelDataSchema = {
	// Prefix-Override pro Channel (Block 4: setprefix)
	prefix: "string",
	// Moderation (aus sb-v2s channel_settings): autoban all/promo/agecheck/spam, Ansagen, Crossban
	autobanDisabled: "boolean",
	autobanPromoDisabled: "boolean",
	autobanAgecheckDisabled: "boolean",
	autobanSpamDisabled: "boolean",
	autobanAnnounce: "boolean",
	botbansText: "string",
	crossbanOptIn: "boolean",
	// Erkennung (Block 3, sb-v2: raid_protection, raid_protection_dryrun, language_moderation_enabled, newaccount_guard,
	// newaccount_followers_guard, follow_protection) - alle Default aus, Probelauf der Raid-Erkennung Default an
	raidProtection: "boolean",
	raidProtectionDryRun: "boolean",
	languageModeration: "boolean",
	emoteWaveBan: "boolean",
	newAccountGuard: "boolean",
	newAccountFollowersGuard: "boolean",
	followProtection: "boolean",
	// Channel verlassen: Twitch-Sperre (deactivated/TOS/DMCA/suspended/user_renamed_or_deleted) oder "manual" (part),
	// mit vorherigem Mode - wie Supibots inactiveReason
	inactive: "object",
	// Periodische Posts (Block 4, sb-v2: autostatus/autostatus_next, botpromo/botpromo_next) - naechster Termin in ms
	autostatus: "boolean",
	autostatusNext: "number",
	botpromo: "boolean",
	botpromoNext: "number",
	// clipthat fuer alle Chatter statt nur VIPs/Mods/Broadcaster (Block 7, sb-v2: clipthat_everyone)
	clipthatEveryone: "boolean",
	// Ansagen (Block 8, sb-v2: raid_shoutout_enabled, follow_messages, sub_messages) - alle Default aus
	raidShoutout: "boolean",
	followMessage: "boolean",
	followMessageText: "string",
	subMessage: "boolean",
	subMessageText: "string",
	subGiftMessageText: "string",
	// Stand von sb-v2s autoban_count:<channel> beim Umstieg (Block 10), wird zu den eigenen Auto-Bans addiert
	autobanCountBase: "number",
	// Supibots 7tv: rotierende Emote-Liste je Channel (alexmoderat, 26.10.2026)
	sevenTvRotatingEmotes: "object",
	// !add/!remove (7tv) nur fuer den Streamer statt fuer Mods (ninou2, 29.10.2026)
	sevenTvStreamerOnly: "boolean",
	// strengere Rechte-Stufe je Command: Name -> "mod" | "streamer" (ninou2, 29.10.2026, siehe utils/command-levels)
	commandLevels: "object",
	// !sic-Speicherplaetze: Platz -> { game, title } (ninou2, 27.10.2026)
	streamInfoSlots: "object",
	badgeAlerts: "object",
	// Meldungen zum Twitch-Developer-Changelog je Channel (crons/changelog-watch), mit eigenem Zusatztext
	changelogAlerts: "object",
	// Raid Notify (ninou2, 14.11.2026): Liste von Benachrichtigungen je Channel, siehe utils/raid-notify.ts
	raidNotify: "object",
	// Zweit-Prefix "!" in diesem Channel aus (ninou2, 24.11.2026): neue Channels reagieren nur auf den Bot-Prefix, damit "!setgame" & Co. nicht kollidieren
	altPrefixDisabled: "boolean"
} as const satisfies Record<string, PropertyType>;

export type UserLocation = {
	formatted: string;
	placeID: string;
	components: {
		country: string;
		locality?: string;
		level1?: string;
		level2?: string;
		level3?: string;
	};
	hidden: boolean;
	coordinates: {
		lat: number;
		lng: number;
	};
};

export type ChannelInactive = {
	reason: string;
	since: string;
	/** Mode vor dem Verlassen, wird bei Reaktivierung wiederhergestellt */
	previousMode: "Read" | "Write" | "VIP" | "Moderator";
};

/** Genaue Typen der Eigenschaften (wie Supibots UserDataPropertyMap); der Laufzeit-Typ steht oben im Schema */
export type UserDataPropertyMap = {
	administrator: boolean;
	location: UserLocation;
	timezone: string;
	dashboardSidebar: DashboardSidebarOrder;
};

/** Reihenfolge der Bereiche und der Eintraege je Bereich (Schluessel: Bereichsname bzw. Seitenname) */
export type DashboardSidebarOrder = { sections: string[]; items: Record<string, string[]>; };
/** Wie Supibot, ohne addRedemption (Kanalpunkte-Bindung, alexmoderat 26.10.2026: "Über channelpoint will ich eigentlich nicht") */
export type SevenTvRotatingEmotesData = {
	emoteSetId: string;
	limit?: number;
	emotes: {
		id: string;
		name: string;
		added: number;
		requester: string;
	}[];
};

export type ChannelDataPropertyMap = {
	prefix: string;
	autobanDisabled: boolean;
	autobanPromoDisabled: boolean;
	autobanAgecheckDisabled: boolean;
	autobanSpamDisabled: boolean;
	autobanAnnounce: boolean;
	botbansText: string;
	crossbanOptIn: boolean;
	raidProtection: boolean;
	raidProtectionDryRun: boolean;
	languageModeration: boolean;
	emoteWaveBan: boolean;
	newAccountGuard: boolean;
	newAccountFollowersGuard: boolean;
	followProtection: boolean;
	inactive: ChannelInactive;
	autostatus: boolean;
	autostatusNext: number;
	botpromo: boolean;
	botpromoNext: number;
	clipthatEveryone: boolean;
	raidShoutout: boolean;
	followMessage: boolean;
	followMessageText: string;
	subMessage: boolean;
	subMessageText: string;
	subGiftMessageText: string;
	autobanCountBase: number;
	sevenTvRotatingEmotes: SevenTvRotatingEmotesData;
	sevenTvStreamerOnly: boolean;
	commandLevels: CommandLevelOverrides;
	streamInfoSlots: Record<string, { game: string; title: string; }>;
	/** Meldungen zu neuen globalen Twitch-Badges/Emotes (crons badge-watch und event-watch), mit eigenem Zusatztext */
	badgeAlerts: { enabled: boolean; message?: string; };
	changelogAlerts: { enabled: boolean; message?: string; };
	altPrefixDisabled: boolean;
	raidNotify: { enabled: boolean; items: { id: number; on: boolean; seconds: number; text: string | null; times: number; }[]; uses?: Record<string, number>; };
};

export type UserDataProperty = keyof typeof userDataSchema & keyof UserDataPropertyMap;
export type ChannelDataProperty = keyof typeof channelDataSchema & keyof ChannelDataPropertyMap;
export type UserDataValue<P extends UserDataProperty> = UserDataPropertyMap[P];
export type ChannelDataValue<P extends ChannelDataProperty> = ChannelDataPropertyMap[P];

// Pruefen, dass Schema und Typ-Map dieselben Schluessel haben
type AssertSameKeys<A, B> = [Exclude<keyof A, keyof B>, Exclude<keyof B, keyof A>] extends [never, never] ? true : never;
const userKeysMatch: AssertSameKeys<typeof userDataSchema, UserDataPropertyMap> = true;
const channelKeysMatch: AssertSameKeys<typeof channelDataSchema, ChannelDataPropertyMap> = true;
void userKeysMatch;
void channelKeysMatch;

type Target = {
	table: "User_Alias_Data" | "Channel_Data";
	column: "User_Alias" | "Channel";
	schema: Record<string, PropertyType>;
};

const targets = {
	user: { table: "User_Alias_Data", column: "User_Alias", schema: userDataSchema },
	channel: { table: "Channel_Data", column: "Channel", schema: channelDataSchema }
} as const satisfies Record<string, Target>;

// Werte aendern sich selten und werden oft gelesen -> einfacher In-Memory-Cache
const cache = new Map<string, unknown>();

const checkValue = (type: PropertyType, value: unknown): boolean => {
	if (value === null) {
		return true;
	}
	else if (type === "object") {
		return typeof value === "object" && !Array.isArray(value);
	}

	return typeof value === type;
};

export const getDataProperty = async (kind: keyof typeof targets, id: number, property: string): Promise<unknown> => {
	const target: Target = targets[kind];
	if (!(property in target.schema)) {
		throw new SupiError({ message: "Unknown data property", args: { kind, property } });
	}

	const key = `${kind}:${id}:${property}`;
	if (cache.has(key)) {
		return cache.get(key);
	}

	const raw = await core.Query.getRecordset<string | undefined>(rs => rs
		.select("Value")
		.from("selfbot2_core", target.table)
		.where(`${target.column} = %n`, id)
		.where("Property = %s", property)
		.single()
		.flat("Value")
	);

	const value: unknown = (typeof raw === "string") ? JSON.parse(raw) : null;
	cache.set(key, value);
	return value;
};

export const setDataProperty = async (kind: keyof typeof targets, id: number, property: string, value: unknown): Promise<void> => {
	const target: Target = targets[kind];
	const type = target.schema[property] as PropertyType | undefined;
	if (!type) {
		throw new SupiError({ message: "Unknown data property", args: { kind, property } });
	}
	else if (!checkValue(type, value)) {
		throw new SupiError({ message: "Invalid data property value type", args: { kind, property, type } });
	}

	if (value === null) {
		await core.Query.getRecordDeleter(rd => rd
			.delete()
			.from("selfbot2_core", target.table)
			.where(`${target.column} = %n`, id)
			.where("Property = %s", property)
		);
	}
	else {
		const row = await core.Query.getRow("selfbot2_core", target.table);
		await row.load({ [target.column]: id, Property: property }, true);
		if (!row.loaded) {
			row.setValues({ [target.column]: id, Property: property });
		}

		row.setValues({ Value: JSON.stringify(value) });
		await row.save({ skipLoad: true });
	}

	cache.set(`${kind}:${id}:${property}`, value);
};

/** Nur fuer Tests */
export const clearDataPropertyCache = () => cache.clear();
