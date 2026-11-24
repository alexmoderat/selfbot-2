import type { Channel } from "../classes/channel.ts";
import { fetchTwitchUser } from "../platforms/twitch-utils.ts";
import type { TwitchPlatform } from "../platforms/twitch.ts";

// Watch-Channels (aus sb-v2s !watch): Channels, die der Bot ohne Mod-Status mitliest. Im selfbot ist das ein
// Channel mit Mode "Read" (Supibot-Modell: liest, antwortet nicht). Entfernen setzt ihn auf "Inactive" -
// Channels mit einem anderen Mode (Moderator, Write, ...) bleiben unangetastet.

const getTwitch = () => sb.Platform.getAsserted("twitch") as TwitchPlatform;

export const listWatchChannels = () => [...sb.Channel.data.values()].filter(i => i.Platform === getTwitch() && i.Mode === "Read");

export type AddResult = { ok: true; channel: Channel; created: boolean; } | { ok: false; reason: "notfound" | "active"; channel?: Channel; };

export const addWatchChannel = async (login: string): Promise<AddResult> => {
	const platform = getTwitch();
	const existing = sb.Channel.get(login, platform);
	if (existing && existing.Mode !== "Inactive" && existing.Mode !== "Read") {
		return { ok: false, reason: "active", channel: existing };
	}

	const user = await fetchTwitchUser(login);
	if (!user) {
		return { ok: false, reason: "notfound" };
	}

	// Umbenannt: per ID schon bekannt
	let channel = existing ?? sb.Channel.getBySpecificId(user.id, platform);
	if (channel && channel.Mode !== "Inactive" && channel.Mode !== "Read") {
		return { ok: false, reason: "active", channel };
	}

	const created = !channel;
	if (!channel) {
		channel = await sb.Channel.add(user.login, platform, "Read", user.id);
	}
	else if (channel.Mode !== "Read") {
		await channel.saveProperty("Mode", "Read");
	}

	await platform.joinChannel(channel);
	return { ok: true, channel, created };
};

/** false, wenn der Channel kein Watch-Channel war */
export const removeWatchChannel = async (login: string): Promise<boolean> => {
	const channel = sb.Channel.get(login, getTwitch());
	if (channel?.Mode !== "Read") {
		return false;
	}

	await channel.saveProperty("Mode", "Inactive");
	await getTwitch().leaveChannel(channel);
	return true;
};
