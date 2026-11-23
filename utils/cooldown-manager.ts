// Cooldowns pro Channel+User+Command und "pending"-Sperre pro User (ein Command gleichzeitig),
// wie in Supibots utils/cooldown-manager.ts - hier ohne die Sonderfaelle fuer Discord/Pipes.

type ChannelKey = number | symbol;
type Pending = { description: string; expires: number; };

export default class CooldownManager {
	readonly #cooldowns = new Map<string, number>();
	readonly #pending = new Map<number, Pending>();
	readonly #pendingTimeout: number;

	constructor (pendingTimeout: number = 300_000) {
		this.#pendingTimeout = pendingTimeout;
	}

	static #key (channel: ChannelKey, user: number, command: string) {
		const channelPart = (typeof channel === "symbol") ? "pm" : String(channel);
		return `${channelPart}:${user}:${command}`;
	}

	/** true = darf ausgefuehrt werden */
	check (channel: ChannelKey, user: number, command: string, skipPending: boolean = false, now: number = Date.now()): boolean {
		if (!skipPending && this.fetchPending(user, now)) {
			return false;
		}

		const until = this.#cooldowns.get(CooldownManager.#key(channel, user, command));
		return (until === undefined || until <= now);
	}

	set (channel: ChannelKey, user: number, command: string, length: number, now: number = Date.now()) {
		if (length <= 0) {
			return;
		}

		this.#cooldowns.set(CooldownManager.#key(channel, user, command), now + length);
	}

	/** Restzeit einer laufenden Sperre (Sekunden aufgerundet), fuer das Flag "cooldown-notice" */
	remaining (channel: ChannelKey, user: number, command: string, now: number = Date.now()): { seconds: number; until: number; } | 0 {
		const until = this.#cooldowns.get(CooldownManager.#key(channel, user, command));
		if (until === undefined || until <= now) {
			return 0;
		}

		return { seconds: Math.max(1, Math.ceil((until - now) / 1000)), until };
	}

	unset (channel: ChannelKey, user: number, command: string) {
		this.#cooldowns.delete(CooldownManager.#key(channel, user, command));
	}

	setPending (user: number, description: string, now: number = Date.now()) {
		this.#pending.set(user, { description, expires: now + this.#pendingTimeout });
	}

	fetchPending (user: number, now: number = Date.now()): Pending | null {
		const pending = this.#pending.get(user);
		if (!pending) {
			return null;
		}
		else if (pending.expires <= now) {
			this.#pending.delete(user);
			return null;
		}

		return pending;
	}

	unsetPending (user: number) {
		this.#pending.delete(user);
	}

	/** Abgelaufene Eintraege entfernen, damit die Maps nicht endlos wachsen */
	prune (now: number = Date.now()) {
		for (const [key, until] of this.#cooldowns) {
			if (until <= now) {
				this.#cooldowns.delete(key);
			}
		}
		for (const [user, pending] of this.#pending) {
			if (pending.expires <= now) {
				this.#pending.delete(user);
			}
		}
	}
}
