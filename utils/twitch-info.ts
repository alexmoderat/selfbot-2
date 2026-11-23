import type { RankableClip } from "./topclips.ts";

// Helix-Abfragen fuer Block 7 (Clips, Emotes, Channel-Infos, VODs), aus sb-v2s src/services/twitch-api.ts

export type Clip = RankableClip & { id: string; creator_name: string; };

/** Clips eines Channels (Helix "Get Clips", hoechstens 100 je Abfrage) */
export const fetchClips = async (broadcasterId: string, first = 20, extra: Record<string, string> = {}): Promise<Clip[]> => {
	const response = await core.Got.get("Helix")<{ data: Clip[]; }>({
		url: "clips",
		searchParams: { broadcaster_id: broadcasterId, first, ...extra }
	});
	if (!response.ok) {
		throw new Error(`Helix clips: ${response.statusCode}`);
	}
	return response.body.data;
};

export type CreateClipResult = { id: string; ready: boolean; } | { error: "offline" | "forbidden" | "failed"; };

/** Clip der letzten `duration` Sekunden erstellen und bis ~16 s auf die Verarbeitung warten (sb-v2s createClip) */
export const createClip = async (broadcasterId: string, duration = 60, title?: string): Promise<CreateClipResult> => {
	const response = await core.Got.get("Helix")<{ data?: { id: string; }[]; }>({
		method: "POST",
		url: "clips",
		searchParams: { broadcaster_id: broadcasterId, duration, ...((title) ? { title } : {}) }
	});

	if (response.statusCode === 404) {
		return { error: "offline" };
	}
	else if (response.statusCode === 403) {
		return { error: "forbidden" };
	}

	const id = (response.ok) ? response.body.data?.[0]?.id : undefined;
	if (!id) {
		console.warn(`[twitch-info] createClip ${broadcasterId}: ${response.statusCode} ${JSON.stringify(response.body)}`);
		return { error: "failed" };
	}

	for (let i = 0; i < 8; i++) {
		await new Promise(resolve => setTimeout(resolve, 2000));
		const check = await core.Got.get("Helix")<{ data: unknown[]; }>({ url: "clips", searchParams: { id } }).catch(() => null);
		if (check?.ok && check.body.data.length > 0) {
			return { id, ready: true };
		}
	}

	return { id, ready: false };
};

export type ChannelEmote = {
	id: string;
	name: string;
	tier: string | null;
	emote_type: string;
	emote_set_id: string;
	format: string[];
	images: { url_1x: string; url_2x: string; url_4x: string; };
};

/** Emotes eines Channels (Helix chat/emotes) */
export const fetchChannelEmotes = async (broadcasterId: string): Promise<ChannelEmote[]> => {
	const response = await core.Got.get("Helix")<{ data: ChannelEmote[]; }>({
		url: "chat/emotes",
		searchParams: { broadcaster_id: broadcasterId }
	});
	if (!response.ok) {
		throw new Error(`Helix chat/emotes: ${response.statusCode}`);
	}
	return response.body.data;
};

/** Titel und Kategorie eines Channels (Helix channels); null, wenn es ihn nicht gibt */
export const fetchChannelInfo = async (broadcasterId: string): Promise<{ title: string; game: string | null; } | null> => {
	const response = await core.Got.get("Helix")<{ data: { title?: string; game_name?: string; }[]; }>({
		url: "channels",
		searchParams: { broadcaster_id: broadcasterId }
	});
	const data = (response.ok) ? response.body.data[0] : undefined;
	return (data) ? { title: data.title ?? "", game: data.game_name || null } : null;
};

export type HelixVideo = { url: string; title: string; duration: string; created_at: string; };

/** Archiv-VODs eines Users, neueste zuerst */
export const fetchArchiveVideos = async (userId: string, first: number): Promise<HelixVideo[]> => {
	const response = await core.Got.get("Helix")<{ data: HelixVideo[]; }>({
		url: "videos",
		searchParams: { user_id: userId, type: "archive", first }
	});
	if (!response.ok) {
		throw new Error(`Helix videos: ${response.statusCode}`);
	}
	return response.body.data;
};
