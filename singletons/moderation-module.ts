import { getConfig } from "../config.ts";
import * as phrases from "./moderation-phrases.ts";
import * as actions from "./moderation.ts";
import * as lowTrust from "./low-trust-state.ts";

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

	async initialize () {
		await phrases.initialize();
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
