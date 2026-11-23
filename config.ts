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
		// "eventsub" (Standard): Chat und Stream-Status per EventSub-Webhook, gesendet ueber Helix.
		// "irc": Chat lesen und senden per IRC, Stream-Status per PubSub, kein Webhook (Gabriels Bot, 30.10.2026)
		transport: z.enum(["eventsub", "irc"]).default("eventsub"),
		// Lokaler HTTP-Server fuer EventSub-Webhooks, nginx leitet publicUrl dorthin weiter (nur transport "eventsub")
		webhook: z.object({
			port: z.int().positive(),
			publicUrl: z.url()
		}).optional(),
		// Zeitspanne, in der eine bereits gesehene Message-ID verworfen wird (Twitch liefert ggf. doppelt)
		dedupeWindow: z.int().positive()
	}).refine(i => i.transport === "irc" || i.webhook, { message: "webhook is required for transport \"eventsub\"" })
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

const kickPlatformSchema = z.object({
	ID: z.int().positive(),
	type: z.literal("kick"),
	active: z.boolean(),
	selfName: z.string(),
	selfId: z.string(),
	messageLimit: z.int().positive(),
	platform: z.object({
		// Lokaler HTTP-Server fuer Kick-Webhooks; die oeffentliche Adresse wird in der Kick-App eingetragen
		webhook: z.object({
			port: z.int().positive()
		}),
		dedupeWindow: z.int().positive(),
		// Erlaubte eingebaute Commands (Namen), null = alle - viele Commands sprechen nur Twitch
		commandWhitelist: z.array(z.string()).nullable()
	})
});

export const platformConfigSchema = z.discriminatedUnion("type", [twitchPlatformSchema, kickPlatformSchema, netPlatformSchema]);
export type PlatformConfig = z.infer<typeof platformConfigSchema>;
export type TwitchPlatformConfig = z.infer<typeof twitchPlatformSchema>;
export type KickPlatformConfig = z.infer<typeof kickPlatformSchema>;
export type NetPlatformConfig = z.infer<typeof netPlatformSchema>;

const configSchema = z.object({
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
		// Reminder-Limits wie bei Supibot
		maxIncomingActiveReminders: z.int().positive(),
		maxOutgoingActiveReminders: z.int().positive(),
		maxIncomingScheduledReminders: z.int().positive(),
		maxOutgoingScheduledReminders: z.int().positive()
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
