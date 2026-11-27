// Reine Helfer der Channel-Suche ueber die CatQuery-Firehose (crons/role-discover): Nachrichten lesen, Kandidaten waehlen.
// Anleitung: https://catquery.com/docs/firehose

import { isLogin, type Candidate, type Role } from "./role-crawl.ts";

/** Nur diese Badges stehen fuer Rollen, die der Crawler speichert */
const BADGE_ROLES: Record<string, Role> = { moderator: "mod", lead_moderator: "mod", vip: "vip" };

export type RolePair = { channel: string; role: Role; user: string; };
export type Sighting = RolePair & { channelId: string | null; };

type FirehoseMessage = { channel?: unknown; username?: unknown; tags?: Record<string, unknown> | null; };

/** Mod-/VIP-Badges einer Nachricht (JSON-Format); alles andere ergibt eine leere Liste. Texte werden nicht angefasst */
export const parseSightings = (data: string): Sighting[] => {
	let message: FirehoseMessage | null;
	try {
		message = JSON.parse(data) as FirehoseMessage | null;
	}
	catch {
		return [];
	}

	const { channel, username, tags } = message ?? {};
	if (typeof channel !== "string" || typeof username !== "string" || typeof tags?.badges !== "string" || !isLogin(channel) || !isLogin(username)) {
		return [];
	}

	const roomId = tags["room-id"];
	const channelId = (typeof roomId === "string" && /^\d+$/.test(roomId)) ? roomId : null;
	return tags.badges.split(",").flatMap(badge => {
		const name = badge.split("/")[0];
		return (Object.hasOwn(BADGE_ROLES, name)) ? [{ channel, channelId, role: BADGE_ROLES[name], user: username }] : [];
	});
};

export const roleKey = (pair: RolePair) => `${pair.channel} ${pair.role} ${pair.user}`;

export type UnknownChannel = Candidate & { unknown: number; };

/** Channels mit Rollen, die noch nicht im Bestand sind; die mit den meisten zuerst */
export const rankUnknown = (sightings: readonly Sighting[], known: ReadonlySet<string>): UnknownChannel[] => {
	const channels = new Map<string, UnknownChannel>();
	for (const sighting of sightings) {
		if (known.has(roleKey(sighting))) {
			continue;
		}

		const entry = channels.get(sighting.channel) ?? { login: sighting.channel, id: null, unknown: 0 };
		entry.id ??= sighting.channelId;
		entry.unknown++;
		channels.set(sighting.channel, entry);
	}

	return [...channels.values()].sort((a, b) => b.unknown - a.unknown);
};

/** Stand in der Warteschlange: "recheck" = lange genug gelesen, "wait" = steht noch an oder war gerade erst dran */
export type QueueState = "recheck" | "wait";

/** Hoechstens limit Channels: unbekannte kommen neu dazu, gelesene werden vorgezogen */
export const pickFromFirehose = (ranked: readonly UnknownChannel[], queue: ReadonlyMap<string, QueueState>, limit: number) => {
	const fresh: Candidate[] = [];
	const recheck: string[] = [];
	for (const { login, id } of ranked) {
		if (fresh.length + recheck.length >= limit) {
			break;
		}

		const state = queue.get(login);
		if (state === undefined) {
			fresh.push({ login, id });
		}
		else if (state === "recheck") {
			recheck.push(login);
		}
	}

	return { fresh, recheck };
};
