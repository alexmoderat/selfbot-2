import { getConfig } from "../config.ts";
import type { Channel } from "../classes/channel.ts";
import type { Platform } from "../platforms/template.ts";
import * as phrases from "./moderation-phrases.ts";
import * as actions from "./moderation.ts";
import * as lowTrust from "./low-trust-state.ts";
import * as raid from "./raid-suppression.ts";
import * as networkBot from "./network-bot-detector.ts";

/**
 * Das Moderationsmodul als Objekt unter sb.modules.moderation (wie bei den Bots von fookstee und drapsnatt:
 * "sb js sb.modules.moderation" -> {"banphrasesTriggered":155,"config":{...}}). Code greift darauf zu statt die
 * Singletons zu importieren: phrases = Phrasen-Speicher (findMatch, addPhrase, ...), actions = Bannen, Ban-Log, Zaehler.
 * Nur Zaehler und Config erscheinen in der JSON-Ausgabe (toJSON), die Funktionen nicht.
 */
export class ModerationModule {
	readonly phrases = phrases;
	readonly actions = actions;
	/** Von Twitch als verdaechtig markierte User (low-trust-users): suspiciousUsers, banEvaders, isSuspicious(), ... */
	readonly lowTrust = lowTrust;
	/** Kurze Pause der Spam-/Raid-Filter nach einem eingehenden Raid (Copy-Paste-Raidtrains sind normal) */
	readonly raid = raid;
	/** Erkennung gleicher Erstnachrichten in mehreren Channels (first-message-, viewbot-, discord- und social-media-Bots) */
	readonly networkBot = networkBot;

	async initialize () {
		await phrases.initialize();
	}

	/**
	 * Stream-Zustand fuer den Phrasen-Abgleich (Online/Offline-Schalter, Titel-Stichworte). Der Titel wird nur geholt,
	 * wenn der Channel ueberhaupt Phrasen mit Stichworten hat.
	 */
	async streamState (platform: Platform, channel: Channel): Promise<phrases.StreamState> {
		const online = await platform.isChannelLive(channel) === true;
		const title = (online && channel.Specific_ID && phrases.hasTitleKeywords(channel.ID)) ? await actions.getStreamTitle(channel.Specific_ID) : null;
		return { online, title };
	}

	/**
	 * Strafe fuer einen Treffer: Incremental waechst mit jeder Wiederholung (Dauer * Multiplier^(n-1), gedeckelt),
	 * Escalate zaehlt den 1. Treffer nur, straft beim 2. mit Timeout und ab dem 3. mit Ban, sonst gilt die Dauer der Phrase.
	 * punish false = diesmal nicht strafen (nur gezaehlt).
	 */
	penalty (matched: phrases.ModerationPhrase, channelId: number, userId: string): { punish: boolean; duration: number | null; } {
		const key = `${channelId}:${userId}:${matched.ID}`;
		if (matched.Incremental) {
			const { repeatedOffensesThreshold, maxTimeoutDuration } = this.config;
			const count = actions.bumpOffense(key, repeatedOffensesThreshold * 1000);
			return { punish: true, duration: phrases.incrementalDuration(matched.Duration, matched.Multiplier, count, maxTimeoutDuration) };
		}
		else if (matched.Escalate) {
			const count = actions.bumpEscalation(key);
			return (count <= 1) ? { punish: false, duration: null } : { punish: true, duration: (count === 2) ? (matched.Duration ?? 60) : null };
		}

		return { punish: true, duration: matched.Duration };
	}

	readonly #claimed = new Map<string, number>();

	/**
	 * Eine Nachricht nur einmal bestrafen. Dieselbe Nachricht eines markierten Users kommt zweimal an (IRC fuer den
	 * banphrase-filter, PubSub fuer low-trust) - ohne das gaebe es zwei Timeouts und der Wiederholungszaehler liefe doppelt.
	 * true = diese Pruefung darf strafen; ohne ID immer true.
	 */
	claim (messageId: string | null | undefined, now: number = Date.now()) {
		if (!messageId) {
			return true;
		}

		for (const [id, at] of this.#claimed) {
			if (now - at > 60_000) {
				this.#claimed.delete(id);
			}
			else {
				break; // Map ist nach Einfuegezeit sortiert
			}
		}

		if (this.#claimed.has(messageId)) {
			return false;
		}

		this.#claimed.set(messageId, now);
		return true;
	}

	/** Treffer seit dem Start */
	get banphrasesTriggered () {
		return phrases.getStats().banphrasesTriggered;
	}

	/** Zeiten in Sekunden (config.json, values.moderation) */
	get config () {
		return getConfig().values.moderation;
	}

	/** Genauere Zahlen (Phrasen je Ebene, Presets) fuer "sb js sb.modules.moderation.stats()" */
	stats (now: number = Date.now()) {
		const { reloadInterval, ...rest } = phrases.getStats();
		return {
			...rest,
			activeEscalations: actions.countActiveEscalations(now),
			lowTrust: { suspicious: lowTrust.suspiciousUsers.size, banEvaders: lowTrust.banEvaders.size },
			config: { ...this.config, escalateIdle: actions.ESCALATE_IDLE, escalateDefaultTimeout: 60, reloadInterval }
		};
	}

	toJSON () {
		return { banphrasesTriggered: this.banphrasesTriggered, config: this.config };
	}
}
