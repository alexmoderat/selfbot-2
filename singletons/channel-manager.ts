import type { Channel, ChannelMode } from "../classes/channel.ts";
import type { TwitchPlatform } from "../platforms/twitch.ts";
import { fetchModeratedChannels, fetchTwitchUser } from "../platforms/twitch-utils.ts";
import { pubsub } from "./pubsub.ts";
import { getUserBlock, isBlockedUser } from "./blocked-users.ts";

// Channels betreten und verlassen, aus sb-v2s singletons/channels.ts (join/part/findMissing). Im selfbot heisst
// "betreten": Channel-Eintrag aktiv (Mode Moderator, wo der Bot moddet, sonst Write) und EventSub/PubSub abonniert.
// "verlassen": Mode Inactive mit inactive.reason = "manual" - dann holt ihn weder auto-join noch ban-check zurueck
// (sb-v2: parted_channels mit Grund "manual", Vorfall #wiihxhx, 01.08.2026).

const getTwitch = () => sb.Platform.getAsserted("twitch") as TwitchPlatform;

/** Der eigene Channel des Bot-Kontos wird nie verlassen */
export const isProtected = (channel: Channel) => channel.Name === getTwitch().selfName;

const moderatedIds = async () => {
	const list = await fetchModeratedChannels(getTwitch().selfId);
	return (list) ? new Set(list.map(i => i.id)) : null;
};

export type JoinResult =
	| { status: "joined"; channel: Channel; mode: ChannelMode; }
	| { status: "already"; channel: Channel; }
	| { status: "notfound"; }
	| { status: "blocked"; reason: string | null; };

export const joinByLogin = async (login: string): Promise<JoinResult> => {
	const platform = getTwitch();
	const user = await fetchTwitchUser(login);
	if (!user) {
		return { status: "notfound" };
	}

	// Channel eines gesperrten Users: weder per join noch per Website oder auto-join
	const block = await getUserBlock({ login: user.login, twitchId: user.id });
	if (block) {
		return { status: "blocked", reason: block.reason };
	}

	let channel = sb.Channel.getBySpecificId(user.id, platform) ?? sb.Channel.get(user.login, platform);
	if (channel && channel.Mode !== "Inactive") {
		return { status: "already", channel };
	}

	const mods = await moderatedIds();
	const mode: ChannelMode = (mods?.has(user.id) || user.id === platform.selfId) ? "Moderator" : "Write";
	if (!channel) {
		channel = await sb.Channel.add(user.login, platform, mode, user.id);
		// Neue Channels: nur der Bot-Prefix, kein Zweit-Prefix "!" (ninou2, 24.11.2026: "this way will avoid any misunderstanding");
		// mit "<prefix> setprefix !" laesst sich "!" als eigener Prefix wieder einstellen
		await channel.setDataProperty("altPrefixDisabled", true);
	}
	else {
		if (channel.Name !== user.login) {
			await channel.saveProperty("Name", user.login);
		}

		await channel.setDataProperty("inactive", null);
		await channel.saveProperty("Mode", mode);
	}

	await platform.joinChannel(channel);
	return { status: "joined", channel, mode };
};

/**
 * Nachrichten nach dem Beitritt ueber die Website (ninou2, 03.11.2026): ohne Haekchen zuerst der Mod-Hinweis ("@Alexmoderat has
 * joined your channel, for the best use of the commands and features type in the chat: /mod Alexmoderat"), dann die Befehle und das Prefix.
 */
export const JOIN_MESSAGE_DELAY = 4000;
export const joinMessages = (botName: string, isMod: boolean, prefix: string) => [
	(isMod)
		? `@${botName} bot has joined your channel and is ready to use!`
		: `@${botName} bot has joined your channel, for the best use of the bot commands and features type in the chat: /mod ${botName}`,
	`To use the bot commands type: ${prefix} CommandName. All commands can be found here: https://auth.alexmoderat.eu/dashboard#settings`,
	`To use the bot commands and features, the trigger prefix is "${prefix}", example of use: ${prefix} CommandName. You can change this prefix "${prefix}" to any new word/symbol using this command: ${prefix} setprefix YourWord/symbol (max 3 characters). Example of use: ${prefix} setprefix ! , ${prefix} setprefix + , ${prefix} setprefix bot`
];

/** Bot ist gerade Mod geworden: Mode setzen und die Mod-Abos nachziehen */
export const markModerator = async (channel: Channel) => {
	await channel.saveProperty("Mode", "Moderator");
	await getTwitch().joinChannel(channel);
};

/** Mode folgt dem Mod-Status des Bots (Moderator <-> Write); false = nichts geaendert */
export const setModerator = async (channel: Channel, isMod: boolean) => {
	const mode = (isMod) ? "Moderator" : "Write";
	if (channel.Mode === mode) {
		return false;
	}

	const previous = channel.Mode;
	await channel.saveProperty("Mode", mode);
	pubsub.unsubscribeChannel(channel);
	pubsub.subscribeChannel(channel);
	void getTwitch().subscribeFollows(channel);
	console.log(`[channels] #${channel.Name}: ${previous} -> ${mode}`);
	return true;
};

// Mehr Wechsel auf einmal sind eher eine unvollstaendige Helix-Antwort als echte Mod-Wechsel
const MAX_MODE_CHANGES = 20;

/**
 * Mode aller aktiven Channels mit Helix "moderated channels" abgleichen (auto-join, alle 2 min). Read-Channels und der
 * eigene Channel bleiben, wie sie sind.
 */
export const syncModeratorModes = async () => {
	const mods = await moderatedIds();
	if (!mods) {
		return null;
	}

	const changes: { channel: Channel; isMod: boolean; }[] = [];
	for (const channel of sb.Channel.getJoinableForPlatform(getTwitch())) {
		if (isProtected(channel) || !channel.Specific_ID || channel.Mode === "Read") {
			continue;
		}

		const isMod = mods.has(channel.Specific_ID);
		if (isMod !== (channel.Mode === "Moderator")) {
			changes.push({ channel, isMod });
		}
	}

	if (changes.length > MAX_MODE_CHANGES) {
		console.warn(`[channels] ${changes.length} Mod-Wechsel auf einmal - uebersprungen (Helix-Antwort unvollstaendig?)`);
		return null;
	}

	for (const { channel, isMod } of changes) {
		await setModerator(channel, isMod);
	}

	return changes;
};

/** Manuell verlassen (part) */
export const partChannel = async (channel: Channel) => await sb.modules.channelSuspension.suspendChannel(channel, "manual");

/**
 * Mod-Channels des Bot-Kontos, in denen er nicht aktiv ist - ausser manuell verlassene und gesperrte
 * (sb-v2: findMissing). null, wenn Twitch die Liste nicht liefert.
 */
export const findMissing = async () => {
	const platform = getTwitch();
	const list = await fetchModeratedChannels(platform.selfId);
	if (!list) {
		return null;
	}

	const missing: { id: string; login: string; }[] = [];
	for (const item of list) {
		if (await isBlockedUser({ login: item.login, twitchId: item.id })) {
			continue;
		}

		const channel = sb.Channel.getBySpecificId(item.id, platform);
		if (!channel) {
			missing.push(item);
			continue;
		}
		else if (channel.Mode !== "Inactive") {
			continue;
		}

		// Gesperrte holt ban-check zurueck, manuell verlassene bleiben draussen
		const inactive = await sb.modules.channelSuspension.getSuspension(channel);
		if (!inactive) {
			missing.push(item);
		}
	}

	return missing;
};

/** Aktive Channels, in denen der Bot nicht (mehr) Mod ist - ohne den eigenen (sb-v2: extrachannels) */
export const findExtra = async () => {
	const platform = getTwitch();
	const mods = await moderatedIds();
	if (!mods) {
		return null;
	}

	return sb.Channel.getJoinableForPlatform(platform).filter(i => !mods.has(i.Specific_ID ?? "") && !isProtected(i));
};

