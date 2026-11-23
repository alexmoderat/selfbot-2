import { CronJob } from "cron";
import { SupiDate, type Batch } from "supi-core";

import type { Channel } from "../classes/channel.ts";
import type { User } from "../classes/user.ts";

// Chat-Logging wie Supibots singletons/logger.ts (push, updateLastSeen, Cron-Takte aus Supibots config-default):
// - "Lines": jede Nachricht in selfbot2_chat_line.<channel> (ID, Platform_ID = Twitch-User-ID, Text, Posted),
//   gesammelt und jede Minute geschrieben
// - "Meta": Message_Meta_User_Alias (Nachrichtenzahl, erste/letzte Nachricht), alle 5 Minuten per
//   ON DUPLICATE KEY UPDATE; die erste Nachricht setzt ein Trigger beim ersten INSERT
// Ersetzt sb-v2s chat-logger (eine Tabelle chat_logs) - alexmoderat, 23.10.2026: "Supibot-Modell".

const SCHEMA = "selfbot2_chat_line";
const LINES_CRON = "0 * * * * *";
const META_CRON = "0 */5 * * * *";
// Supibot: loggingWarnLimit - ein Channel mit mehr Zeilen pro Takt wird verworfen statt die DB zu fluten
const WARN_LIMIT = 2500;

// first*: erste Nachricht dieses Pakets - Supibot liess den Trigger die LETZTE als erste eintragen (bis zu 5 Minuten daneben)
type MetaEntry = { message: string; count: number; date: SupiDate; firstMessage: string; firstDate: SupiDate; };

export const createMessageLoggingTable = async (tableName: string) => {
	if (await core.Query.isTablePresent(SCHEMA, tableName)) {
		return { success: false };
	}

	await core.Query.raw(`
		CREATE TABLE IF NOT EXISTS ${SCHEMA}.\`${tableName}\` (
			\`ID\` INT(11) UNSIGNED NOT NULL AUTO_INCREMENT,
			\`Platform_ID\` VARCHAR(100) NOT NULL,
			\`Text\` TEXT NOT NULL,
			\`Posted\` DATETIME(3) NOT NULL,
			PRIMARY KEY (\`ID\`),
			INDEX \`Platform_ID\` (\`Platform_ID\`)
		)
		COLLATE=\`utf8mb4_general_ci\`
		ENGINE=InnoDB
		PAGE_COMPRESSED=1
	`);

	return { success: true };
};

class ChatLogger {
	readonly #batches = new Map<number, Batch>();
	readonly #batchPromises = new Map<number, Promise<Batch>>();
	readonly #lastSeen = new Map<number, Map<number, MetaEntry>>();
	readonly #lastSeenUser = new Map<number, number>();
	readonly #crons: CronJob[] = [];
	#metaRunning = false;
	#started = false;

	start () {
		if (this.#started) {
			return;
		}

		this.#started = true;
		this.#crons.push(
			CronJob.from({ cronTime: LINES_CRON, onTick: () => this.#storeLines(), start: true }),
			CronJob.from({ cronTime: META_CRON, onTick: () => void this.#storeMeta(), start: true })
		);
	}

	async #getBatch (channel: Channel) {
		const existing = this.#batches.get(channel.ID);
		if (existing) {
			return existing;
		}

		let promise = this.#batchPromises.get(channel.ID);
		if (!promise) {
			promise = (async () => {
				await createMessageLoggingTable(channel.getDatabaseName());
				const batch = await core.Query.getBatch(SCHEMA, channel.getDatabaseName(), ["Text", "Posted", "Platform_ID"]);
				this.#batches.set(channel.ID, batch);
				return batch;
			})().finally(() => this.#batchPromises.delete(channel.ID));
			this.#batchPromises.set(channel.ID, promise);
		}

		return await promise;
	}

	/** Nachricht fuer selfbot2_chat_line einreihen (nur Channels mit Logging "Lines") */
	async push (message: string, user: User, channel: Channel) {
		if (!channel.Logging.has("Lines")) {
			return;
		}

		const batch = await this.#getBatch(channel);
		batch.add({
			Text: message,
			Posted: new SupiDate(),
			Platform_ID: user.Twitch_ID ?? user.Name
		});
	}

	/** Meta-Daten (letzte Nachricht, Zaehler) fuer Message_Meta_User_Alias vormerken */
	updateLastSeen (options: { channel: Channel; user: User; message: string; }) {
		const { channel, user, message } = options;
		if (!channel.Logging.has("Meta")) {
			return;
		}

		let map = this.#lastSeen.get(channel.ID);
		if (!map) {
			map = new Map();
			this.#lastSeen.set(channel.ID, map);
		}

		const now = new SupiDate();
		const text = message.slice(0, 2000);
		const previous = map.get(user.ID);
		this.#lastSeenUser.set(user.ID, now.valueOf());
		map.set(user.ID, {
			message: text,
			count: (previous?.count ?? 0) + 1,
			date: now,
			firstMessage: previous?.firstMessage ?? text,
			firstDate: previous?.firstDate ?? now
		});
	}

	/** Zuletzt gesehen laut Speicher (noch nicht geschrieben); null, wenn seit dem Start nichts kam */
	getUserLastSeen (userId: number): SupiDate | null {
		const value = this.#lastSeenUser.get(userId);
		return (value) ? new SupiDate(value) : null;
	}

	#storeLines () {
		let i = 0;
		for (const [channelId, batch] of this.#batches) {
			if (batch.records.length === 0) {
				continue;
			}
			else if (batch.records.length > WARN_LIMIT) {
				const channel = sb.Channel.get(channelId);
				console.warn(`[chat-logger] #${channel?.Name ?? channelId} ueber dem Limit: ${batch.records.length}/${WARN_LIMIT} - verworfen`);
				batch.clear();
				continue;
			}

			// Zeitversetzt, damit nicht alle Channels gleichzeitig schreiben (wie Supibot)
			setTimeout(() => void batch.insert().catch((e: unknown) => console.warn("[chat-logger] Zeilen schreiben fehlgeschlagen", e)), i * 250);
			i++;
		}
	}

	async #storeMeta () {
		if (this.#metaRunning) {
			return;
		}

		this.#metaRunning = true;
		try {
			const data: [number, number, number, string, string, string, string][] = [];
			for (const [channelId, userMap] of this.#lastSeen) {
				for (const [userId, entry] of userMap) {
					data.push([userId, channelId, entry.count, entry.date.sqlDateTime(), entry.message, entry.firstDate.sqlDateTime(), entry.firstMessage]);
				}

				userMap.clear();
			}

			if (data.length === 0) {
				return;
			}

			await core.Query.pool.batch(
				`INSERT INTO selfbot2_data.Message_Meta_User_Alias
				(User_Alias, Channel, Message_Count, Last_Message_Posted, Last_Message_Text, First_Message_Posted, First_Message_Text)
				VALUES (?, ?, ?, ?, ?, ?, ?)
				ON DUPLICATE KEY UPDATE
				Message_Count = Message_Count + VALUES(Message_Count),
				Last_Message_Posted = VALUES(Last_Message_Posted),
				Last_Message_Text = VALUES(Last_Message_Text)`,
				data
			);
		}
		catch (e) {
			console.warn("[chat-logger] Meta schreiben fehlgeschlagen", e);
		}
		finally {
			this.#metaRunning = false;
		}
	}

	/** Beim Beenden alles Gepufferte schreiben */
	async flush () {
		const pending = [...this.#batches.values()].filter(i => i.records.length > 0).map(i => i.insert().catch(() => {}));
		await Promise.all([...pending, this.#storeMeta()]);
	}

	destroy () {
		for (const cron of this.#crons) {
			void cron.stop();
		}
	}
}

export const chatLogger = new ChatLogger();
