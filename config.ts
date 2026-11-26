import { existsSync, readFileSync } from "node:fs";
import * as z from "zod";

const moduleListSchema = z.object({
	disableAll: z.boolean(),
	blacklist: z.array(z.string()),
	whitelist: z.array(z.string())
});

const twitchPlatformSchema = z.object({
	ID: z.int().positive(),
	type: z.literal("twitch"),
	active: z.boolean(),
	selfName: z.string(),
	selfId: z.string(),
	messageLimit: z.int().positive(),
	platform: z.object({
		// Zeitspanne, in der eine bereits gesehene Message-ID verworfen wird (Twitch liefert ggf. doppelt)
		dedupeWindow: z.int().positive()
	})
});

const netPlatformSchema = z.object({
	ID: z.int().positive(),
	type: z.literal("net"),
	active: z.boolean(),
	selfName: z.string(),
	selfId: z.string(),
	messageLimit: z.int().positive(),
	platform: z.object({
		port: z.int().positive()
	})
});

export const platformConfigSchema = z.discriminatedUnion("type", [twitchPlatformSchema, netPlatformSchema]);
export type PlatformConfig = z.infer<typeof platformConfigSchema>;
export type TwitchPlatformConfig = z.infer<typeof twitchPlatformSchema>;
export type NetPlatformConfig = z.infer<typeof netPlatformSchema>;

// Zugang zur geteilten Postgres-DB des utility-Bots (utility_next): Reminder, Command-Protokoll, Sichtungen, bekannte Bots
const utilityPostgresSchema = z.object({
	host: z.string(),
	port: z.int().positive(),
	user: z.string(),
	password: z.string(),
	database: z.string()
});

const configSchema = z.object({
	utilityPostgres: utilityPostgresSchema.nullable().default(null),
	responses: z.object({
		commandErrorResponse: z.string(),
		defaultBanphrase: z.string()
	}),
	values: z.object({
		pendingCommandTimeout: z.int().positive(),
		commandDetailUrlPrefix: z.string().nullable(),
		/** sb-v2-Checkout fuer !when (Command-Alter aus der alten Git-Historie) */
		legacyRepoPath: z.string().nullable(),
		/** Quellordner der utility-bot-Commands fuer !botcommands ("!"-Commands), null = weglassen */
		otherBotCommandsDir: z.string().nullable(),
		massPingBanphraseThreshold: z.int().positive(),
		/** Channel fuer Ban-Ansagen ("alexmoderat_modlogs" in sb-v2); null = aus (Testphase) */
		modLogChannel: z.string().nullable(),
		/**
		 * Channels des utility-bots (sb-v2-Code, Prefix "!", antwortet dort als alexmoderat): dort gehoert "!" ihm,
		 * der selfbot reagiert nur auf "sb" - sonst kaemen Antworten doppelt (alexmoderat, 24.10.2026)
		 */
		utilityChannels: z.array(z.string()).default([]),
		/** Namen und Aliase, die dort der utility-bot beantwortet; leer = aus otherBotCommandsDir lesen */
		utilityCommands: z.array(z.string()).default([]),
		// Reminder-Limits wie bei Supibot
		maxIncomingActiveReminders: z.int().positive(),
		maxOutgoingActiveReminders: z.int().positive(),
		maxIncomingScheduledReminders: z.int().positive(),
		maxOutgoingScheduledReminders: z.int().positive(),
		// Moderation (Sekunden): wie lange ein Treffer als Wiederholung zaehlt, laengster Timeout (Twitch: 14 Tage),
		// wie lange letzte Nachrichten eines Users im Speicher bleiben
		// IRC: Channels je Verbindung (Standard 25; die Bibliothek legt bei Bedarf weitere Verbindungen an)
		irc: z.object({
			maxChannelsPerConnection: z.int().positive(),
			// Twitch-Limits fuer Joins und Nachrichten: default (20 Joins/10 s), knownBot, verifiedBot - nur verifizierte Bots duerfen verifiedBot
			rateLimits: z.enum(["default", "knownBot", "verifiedBot"])
		}).default({ maxChannelsPerConnection: 25, rateLimits: "default" }),
		// Timer: kleinstes erlaubtes Intervall in Sekunden (Standard 300 = 5 min; fuer Tests z. B. 1 setzen)
		timers: z.object({ minIntervalSeconds: z.int().positive() }).default({ minIntervalSeconds: 300 }),
		moderation: z.object({
			repeatedOffensesThreshold: z.int().positive(),
			maxTimeoutDuration: z.int().positive(),
			recentMessageTTL: z.int().positive()
		}).default({ repeatedOffensesThreshold: 7200, maxTimeoutDuration: 1_209_600, recentMessageTTL: 600 })
	}),
	api: z.object({
		port: z.int().positive()
	}),
	modules: z.object({
		"chat-modules": moduleListSchema,
		commands: moduleListSchema.extend({
			prefix: z.string().min(1)
		}),
		crons: moduleListSchema
	}),
	platforms: z.array(platformConfigSchema)
});

export type Config = z.infer<typeof configSchema>;

let config: Config | undefined;
export const getConfig = (): Config => {
	if (config) {
		return config;
	}

	// Wie bei Supibot: config.json (lokal, git-ignoriert) hat Vorrang, sonst die Vorlage
	const url = new URL("./config.json", import.meta.url);
	const fallback = new URL("./config-default.json", import.meta.url);
	const path = (existsSync(url)) ? url : fallback;

	const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
	config = configSchema.parse(raw);
	return config;
};
