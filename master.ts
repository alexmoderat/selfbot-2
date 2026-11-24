import * as supiCore from "supi-core";

import { getConfig } from "./config.ts";
import initializeInternalApi from "./api/index.ts";
import { startWebServer } from "./web/index.ts";
import { commandDefinitions } from "./commands/index.ts";
import { chatModuleDefinitions } from "./chat-modules/index.ts";
import { cronDefinitions } from "./crons/index.ts";
import { definitions as gotDefinitions } from "./gots/index.ts";

import { AwayFromKeyboard } from "./classes/afk.ts";
import { Banphrase } from "./classes/banphrase.ts";
import { Channel } from "./classes/channel.ts";
import { ChatModuleManager, type ChatModuleDefinition } from "./classes/chat-module.ts";
import { Command, type CommandDefinition } from "./classes/command.ts";
import { CronWrapper, type CronDefinition } from "./classes/cron.ts";
import { Filter } from "./classes/filter.ts";
import { Reminder } from "./classes/reminder.ts";
import { User } from "./classes/user.ts";
import { Platform } from "./platforms/template.ts";
import { ModerationModule } from "./singletons/moderation-module.ts";
import * as customCommands from "./singletons/custom-commands.ts";
import * as triggerCommands from "./singletons/trigger-commands.ts";
import * as channelStats from "./singletons/channel-stats.ts";
import * as streamTracking from "./singletons/stream-tracking.ts";
import { chatLogger } from "./singletons/chat-logger.ts";
import * as notifications from "./singletons/notifications.ts";
import * as channelManager from "./singletons/channel-manager.ts";
import * as channelSuspension from "./singletons/channel-suspension.ts";
import * as fakeLive from "./singletons/fake-live.ts";
import * as watchChannels from "./singletons/watch-channels.ts";
import * as watchAlerts from "./singletons/watch-alerts.ts";
import * as modLeaderboard from "./singletons/mod-leaderboard.ts";
import * as watchlist from "./singletons/watchlist.ts";
import * as eventFeed from "./singletons/event-feed.ts";
import * as colorCycler from "./singletons/color-cycler.ts";
import { registerBotStatusVariables } from "./utils/bot-status.ts";
import { ircReader } from "./singletons/irc-reader.ts";
import { pubsub } from "./singletons/pubsub.ts";

type ModuleListConfig = {
	disableAll: boolean;
	blacklist: string[];
	whitelist: string[];
};

interface GlobalSb {
	API: ReturnType<typeof initializeInternalApi>;
	AwayFromKeyboard: typeof AwayFromKeyboard;
	Banphrase: typeof Banphrase;
	Channel: typeof Channel;
	ChatModule: ChatModuleManager;
	Command: typeof Command;
	Crons: CronWrapper[];
	Filter: typeof Filter;
	/** Zustand der Module fuer den debug-Command, z. B. "sb js sb.modules.moderation" */
	modules: { moderation: ModerationModule; customCommands: typeof customCommands; triggerCommands: typeof triggerCommands; channelStats: typeof channelStats; streamTracking: typeof streamTracking; chatLogger: typeof chatLogger; notifications: typeof notifications; channelManager: typeof channelManager; channelSuspension: typeof channelSuspension; fakeLive: typeof fakeLive; watchChannels: typeof watchChannels; watchAlerts: typeof watchAlerts; modLeaderboard: typeof modLeaderboard; watchlist: typeof watchlist; eventFeed: typeof eventFeed; colorCycler: typeof colorCycler; };
	Platform: typeof Platform;
	Reminder: typeof Reminder;
	User: typeof User;
}
interface GlobalCore {
	Got: supiCore.GotRegistry;
	Cache: supiCore.Cache;
	Query: supiCore.Query;
	Utils: supiCore.Utils;
}

declare global {
	var sb: GlobalSb;
	var core: GlobalCore;
}

// Wie Supibots filterModuleDefinitions: disableAll > blacklist/whitelist > alles
function filterModuleDefinitions<T> (definitions: readonly T[], getName: (item: T) => string, config: ModuleListConfig): T[] {
	const { disableAll, whitelist, blacklist } = config;
	if (whitelist.length > 0 && blacklist.length > 0) {
		throw new Error("Cannot combine blacklist and whitelist");
	}
	else if (disableAll) {
		return [];
	}
	else if (whitelist.length > 0) {
		return definitions.filter(i => whitelist.includes(getName(i)));
	}

	return definitions.filter(i => !blacklist.includes(getName(i)));
}

const config = getConfig();
const activePlatforms = config.platforms.filter(i => i.active);
if (activePlatforms.length === 0) {
	throw new Error("No platforms configured! selfbot will now exit.");
}

console.groupCollapsed("Initialize timers");
console.time("supi-core");

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST, MARIA_CONNECTION_LIMIT, REDIS_HOST, REDIS_DB } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}
if (!REDIS_HOST) {
	throw new Error("Missing Redis connection configuration");
}

globalThis.core = {
	Got: supiCore.GotRegistry.fromDefinitions(gotDefinitions),
	// Eigene Redis-DB (10), damit sich Schluessel nicht mit dem alten selfbot (9) ueberschneiden
	Cache: new supiCore.Cache({ host: REDIS_HOST, db: Number(REDIS_DB ?? 0) }),
	Query: new supiCore.Query({
		user: MARIA_USER,
		password: MARIA_PASSWORD,
		host: MARIA_HOST,
		connectionLimit: (MARIA_CONNECTION_LIMIT) ? Number(MARIA_CONNECTION_LIMIT) : null
	}),
	Utils: new supiCore.Utils()
};

console.timeEnd("supi-core");
console.time("basic bot modules");

for (const definition of activePlatforms) {
	await Platform.create(definition);
}

await Promise.all([Command.initialize(), User.initialize(), Channel.initialize(), AwayFromKeyboard.initialize(), Banphrase.initialize(), Filter.initialize()]);
// Reminder braucht Channels und Plattformen (Zeit-Reminder feuern sofort nach dem Laden)
await Reminder.initialize();

const commands = filterModuleDefinitions<CommandDefinition>(commandDefinitions, i => i.Name, config.modules.commands);
Command.importData(commands);

const chatModules = filterModuleDefinitions<ChatModuleDefinition>(chatModuleDefinitions, i => i.name, config.modules["chat-modules"]);

globalThis.sb = {
	API: initializeInternalApi(config.api.port),
	AwayFromKeyboard,
	Banphrase,
	Channel,
	ChatModule: new ChatModuleManager(chatModules),
	Command,
	Crons: [],
	Filter,
	modules: {
		moderation: new ModerationModule(),
		customCommands,
		triggerCommands,
		channelStats,
		streamTracking,
		chatLogger,
		notifications,
		channelManager,
		channelSuspension,
		fakeLive,
		watchChannels,
		watchAlerts,
		modLeaderboard,
		watchlist,
		eventFeed,
		colorCycler
	},
	Platform,
	Reminder,
	User
};

await sb.modules.moderation.initialize();
await sb.modules.colorCycler.initialize();
registerBotStatusVariables({
	irc: () => ircReader.status(),
	pubsub: () => pubsub.status(),
	live: () => (sb.Platform.get("twitch") as { liveIds?: ReadonlySet<string>; } | null)?.liveIds?.size ?? 0
});
await sb.ChatModule.initialize();
// Website (Login, Dashboard, Status-/Statistikseiten, /v1-API) hinter nginx; ohne WEB_PORT bleibt sie aus
if (process.env.WEB_PORT) {
	startWebServer(Number(process.env.WEB_PORT));
}
console.timeEnd("basic bot modules");

for (const platform of Platform.list) {
	console.time(`Platform connect: ${platform.name}`);
	await platform.connect();
	console.timeEnd(`Platform connect: ${platform.name}`);
}

// pm2 stoppt mit SIGINT: Gepuffertes noch schreiben (bis zu einer Minute Zeilen, fuenf Minuten Meta)
sb.modules.chatLogger.start();
process.once("SIGINT", () => {
	void sb.modules.chatLogger.flush().finally(() => process.exit(0));
	setTimeout(() => process.exit(0), 1500).unref();
});

const crons = filterModuleDefinitions<CronDefinition>(cronDefinitions, i => i.name, config.modules.crons);
sb.Crons = crons.map(i => new CronWrapper(i));

console.groupEnd();
console.log(`Bereit - ${Command.data.size} Commands, ${chatModules.length} Module, ${sb.Crons.length} Cron(s), ${Channel.data.size} Channel(s), Prefix '${Command.prefix}'`);

process.on("unhandledRejection", (reason) => {
	console.warn("Unhandled rejection", reason);
});
