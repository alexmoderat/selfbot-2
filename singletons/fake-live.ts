import { SupiDate } from "supi-core";

import type { Channel } from "../classes/channel.ts";
import type { Platform } from "../platforms/template.ts";
import { formatAutoBanReason } from "../utils/ban-reason.ts";
import { dHashFromBuffer } from "../utils/image-hash.ts";
import { fetchStreamThumbnailUrl } from "../utils/twitch-lists.ts";
import { reportFakeLive } from "../utils/twitch-gql.ts";

// Daten der Fake-Live-Erkennung, aus sb-v2s stream-hash-log-maria.ts und fake-live-watch-maria.ts.
// Stream_Hash_Log: juengst gesehene Live-Thumbnails (dHash als BIGINT, damit BIT_COUNT(a ^ b) den Abstand in SQL
// rechnet), 7 Tage. Fake_Live_Watch: Warteliste fuer den Cron, ein aufgezeichneter Loop kann beim ersten Blick
// phasenverschoben zu einem anderen Bot-Account stehen (echter Test 30.09.2026: Distanz 22/64 statt Treffer).

const RETENTION_DAYS = 7;
const WATCH_WINDOW = 60 * 60 * 1000;

export type HashMatch = { channel: string; userId: string; distance: number; };

export const toDecimal = (hashHex: string) => {
	if (!/^[0-9a-f]{1,16}$/i.test(hashHex)) {
		throw new Error("invalid hash");
	}
	return BigInt(`0x${hashHex}`).toString();
};

/** hashHex: 16-stelliger dHash-Hex-String (utils/image-hash.ts) */
export const recordHash = async (channel: string, userId: string, hashHex: string) => {
	const row = await core.Query.getRow("selfbot2_data", "Stream_Hash_Log");
	row.setValues({ Channel_Name: channel.toLowerCase(), User_ID: userId, Hash: toDecimal(hashHex) });
	await row.save({ skipLoad: true });
	await core.Query.raw(`DELETE FROM selfbot2_data.Stream_Hash_Log WHERE Seen_At < NOW() - INTERVAL ${RETENTION_DAYS} DAY`);
};

/** Naechster Treffer aus einem ANDEREN Channel innerhalb maxDistance (kleinster Abstand zuerst), sonst null */
export const findHashMatch = async (channel: string, hashHex: string, maxDistance: number): Promise<HashMatch | null> => {
	const rows = await core.Query.raw(`
		SELECT Channel_Name, User_ID, BIT_COUNT(Hash ^ ${toDecimal(hashHex)}) AS Distance
		FROM selfbot2_data.Stream_Hash_Log
		WHERE Channel_Name <> '${core.Query.escapeString(channel.toLowerCase())}'
		HAVING Distance <= ${Number(maxDistance)}
		ORDER BY Distance ASC
		LIMIT 1
	`) as { Channel_Name: string; User_ID: string; Distance: number | bigint; }[];

	const row = rows[0];
	return (row) ? { channel: row.Channel_Name, userId: String(row.User_ID), distance: Number(row.Distance) } : null;
};

/** Neu eintragen oder Ablaufzeit erneuern (erneuter Follow-Versuch) */
export const enqueueWatch = async (channel: string, userId: string) => {
	const expires = new SupiDate(Date.now() + WATCH_WINDOW);
	const row = await core.Query.getRow("selfbot2_data", "Fake_Live_Watch");
	await row.load({ Channel_Name: channel.toLowerCase(), User_ID: userId }, true);
	if (!row.loaded) {
		row.setValues({ Channel_Name: channel.toLowerCase(), User_ID: userId });
	}

	row.setValues({ Expires: expires });
	await row.save({ skipLoad: true });
};

export const removeWatch = async (channel: string, userId: string) => {
	await core.Query.getRecordDeleter(rd => rd
		.delete()
		.from("selfbot2_data", "Fake_Live_Watch")
		.where("Channel_Name = %s", channel.toLowerCase())
		.where("User_ID = %s", userId)
	);
};

export const listPendingWatches = async () => await core.Query.getRecordset<{ Channel_Name: string; User_ID: string; }[]>(rs => rs
	.select("Channel_Name", "User_ID")
	.from("selfbot2_data", "Fake_Live_Watch")
	.where("Expires >= NOW()")
);

export const removeExpiredWatches = async () => {
	await core.Query.raw("DELETE FROM selfbot2_data.Fake_Live_Watch WHERE Expires < NOW()");
};

/** Thumbnail holen und hashen; null, wenn nicht live oder nicht lesbar */
export const hashLiveThumbnail = async (userId: string): Promise<string | null> => {
	const url = await fetchStreamThumbnailUrl(userId).catch(() => null);
	if (!url) {
		return null;
	}

	const response = await core.Got.get("Global")({ url, responseType: "buffer", timeout: { request: 8000 } }).catch(() => null);
	if (!response?.ok) {
		return null;
	}

	return await dHashFromBuffer(Buffer.from(response.rawBody)).catch(() => null);
};

/** Ban + Meldung bei Twitch nach einem Fake-Live-Treffer (auch vom Cron genutzt) */
export const punishFakeLive = async (platform: Platform, channel: Channel, userId: string, userName: string, match: { channel: string; distance: number; }) => {
	const { actions } = sb.modules.moderation;
	const label = `fake live stream (identical video to #${match.channel}, distance ${match.distance}/64)`;
	const ok = await actions.autoBan(actions.targetFromChannel(channel, userId, userName), {
		reason: formatAutoBanReason(label, platform.selfName),
		publicReason: label,
		status: "FAKE_LIVE"
	});
	console.warn(`[fake-live] ${(ok) ? "Gebannt" : "Ban fehlgeschlagen"} (Treffer mit #${match.channel}, Distanz ${match.distance}): ${userName} in #${channel.Name}`);

	if (!process.env.TWITCH_WEB_TOKEN) {
		return;
	}

	const comment = `Automated detection: identical video content to a live stream in #${match.channel} `
		+ `(perceptual hash distance ${match.distance}/64), declared under a mismatched category.`;
	const error = await reportFakeLive(userId, comment).catch((e: unknown) => (e instanceof Error) ? e.message : String(e));
	console.log(`[fake-live] Twitch-Meldung fuer ${userId}: ${(error) ? `fehlgeschlagen (${error})` : "gesendet"}`);
};

/**
 * Fake-Live-Pruefung fuer einen neuen Follower: Thumbnail-Hash gleicht dem Live-Stream eines Followers in einem ANDEREN Channel
 * -> Ban + Meldung (alexmoderat, 30.09.2026: zwei Accounts zeigten exakt dasselbe Video). Ohne Treffer auf die Warteliste, der Cron
 * fake-live-watch tastet bis zu 1 h nach. Nicht live = kein Risiko.
 */
export const checkFakeLiveStream = async (platform: Platform, channel: Channel, userId: string, userName: string, maxDistance: number) => {
	const hash = await hashLiveThumbnail(userId);
	if (!hash) {
		return;
	}

	const match = await findHashMatch(channel.Name, hash, maxDistance).catch(() => null);
	await recordHash(channel.Name, userId, hash).catch((e: unknown) => console.warn("[fake-live] Hash-Eintrag fehlgeschlagen", e));
	if (!match) {
		await enqueueWatch(channel.Name, userId).catch((e: unknown) => console.warn("[fake-live] Warteliste fehlgeschlagen", e));
		return;
	}

	await punishFakeLive(platform, channel, userId, userName, match);
};
