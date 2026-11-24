import type { Channel } from "../classes/channel.ts";
import type { ChannelInactive } from "../classes/custom-data-properties.ts";
import type { TwitchPlatform } from "../platforms/twitch.ts";

// Twitch-seitige Sperren von Channels, in denen der Bot ist - gemeinsamer Zustand von channel-suspension (Modul),
// ban-check (Cron) und checksuspended (Command). sb-v2 partete solche Channels per IRC; hier wird der Channel auf
// Mode "Inactive" gesetzt (keine Nachrichten, kein PubSub, kein Join-Poller) und der vorherige Mode gemerkt.

/** Gruende, die der Bot selbst verwaltet und bei Reaktivierung zuruecknimmt; manuell inaktive Channels bleiben */
export const AUTO_MANAGED_REASONS: ReadonlySet<string> = new Set(["deactivated", "TOS", "DMCA", "suspended"]);

export const getSuspension = async (channel: Channel): Promise<ChannelInactive | null> => await channel.getDataProperty("inactive");

/** Channel wegen Sperre verlassen; false, wenn er schon inaktiv war */
export const suspendChannel = async (channel: Channel, reason: string): Promise<boolean> => {
	if (channel.Mode === "Inactive") {
		return false;
	}

	await channel.setDataProperty("inactive", { reason, since: new Date().toISOString(), previousMode: channel.Mode });
	await channel.saveProperty("Mode", "Inactive");
	await (channel.Platform as TwitchPlatform).leaveChannel(channel).catch((e: unknown) => console.warn(`[suspension] Abos von #${channel.Name} nicht abgebaut`, e));
	console.warn(`[suspension] #${channel.Name} verlassen (${reason})`);
	return true;
};

/**
 * Wieder aktiv: vorherigen Mode herstellen und neu joinen; nur fuer die angegebenen Gruende (Standard: die vom Bot verwalteten).
 * "bot_banned" gibt nur das Unban-Event aus chatrooms-user-v1 frei.
 */
export const reactivateChannel = async (channel: Channel, platform: TwitchPlatform, reasons: ReadonlySet<string> = AUTO_MANAGED_REASONS): Promise<boolean> => {
	const suspension = await getSuspension(channel);
	if (!suspension || !reasons.has(suspension.reason)) {
		return false;
	}

	await channel.saveProperty("Mode", suspension.previousMode);
	await channel.setDataProperty("inactive", null);
	await platform.joinChannel(channel);
	console.log(`[suspension] #${channel.Name} wieder aktiv, Mode ${suspension.previousMode}`);
	return true;
};

/** Alle vom Bot wegen Sperre verlassenen Channels */
export const listSuspended = async (platform: TwitchPlatform) => {
	const result: { channel: Channel; suspension: ChannelInactive; }[] = [];
	for (const channel of sb.Channel.data.values()) {
		if (channel.Platform !== platform || channel.Mode !== "Inactive") {
			continue;
		}

		const suspension = await getSuspension(channel);
		if (suspension && AUTO_MANAGED_REASONS.has(suspension.reason)) {
			result.push({ channel, suspension });
		}
	}

	return result;
};
