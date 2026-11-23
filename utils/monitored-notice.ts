import { clip, redactDomains } from "./redact-message.ts";
import type { MonitoredStatus } from "./catquery-api.ts";

/**
 * Hinweis-Logik fuer bei CatQuery ueberwachte Accounts, aus sb-v2s v2/utils/monitored-notice.ts.
 * Erstnachricht -> nachschlagen -> bei "monitored" ein Hinweis ins Mod-Log. Ohne Netz und Chat testbar.
 * Schutz vor Laerm und vor einem Drittanbieter, den wir nicht fluten wollen:
 *  - Ergebnisse 6 h gemerkt (Fehlschlaege nur 60 s), gleiche Anfrage nie doppelt unterwegs
 *  - pro Account hoechstens ein Hinweis in 12 h (ein Werbe-Account in 389 Channels ergaebe sonst 389 Zeilen)
 *  - hoechstens 6 Hinweise pro Minute
 */
export type NotifierDeps = {
	lookup (login: string): Promise<MonitoredStatus | null>;
	say (text: string): Promise<unknown>;
	now?: () => number;
};

const CACHE_TTL = 6 * 3_600_000;
const FAIL_TTL = 60_000;
const NOTIFY_GAP = 12 * 3_600_000;
const MAX_PER_MINUTE = 6;
const MAX_CACHE = 5000;

export const noticeText = (login: string, reason: string | null, channel: string, message: string) => (
	`👀 @${login} is monitored by CatQuery${(reason) ? ` (${clip(reason, 60)})` : ""} — first message in #${channel}: "${clip(redactDomains(message), 100)}"`
);

export const createNotifier = (deps: NotifierDeps) => {
	const now = deps.now ?? Date.now;
	const cache = new Map<string, { at: number; ok: boolean; status: MonitoredStatus | null; }>();
	const inflight = new Map<string, Promise<MonitoredStatus | null>>();
	const notified = new Map<string, number>();
	let sent: number[] = [];

	const status = async (login: string): Promise<MonitoredStatus | null> => {
		const hit = cache.get(login);
		if (hit && now() - hit.at < ((hit.ok) ? CACHE_TTL : FAIL_TTL)) {
			return hit.status;
		}

		let pending = inflight.get(login);
		if (!pending) {
			pending = deps.lookup(login).catch(() => null).finally(() => inflight.delete(login));
			inflight.set(login, pending);
		}

		const result = await pending;
		if (cache.size >= MAX_CACHE) {
			cache.delete(cache.keys().next().value as string);
		}
		cache.set(login, { at: now(), ok: result !== null, status: result });
		return result;
	};

	/** Ueberwachungsstatus (gecacht); null bei Fehler oder unbekannt */
	const lookup = (login: string) => status(login.toLowerCase());

	/** Hinweis ins Mod-Log (gedrosselt); true, wenn einer gesendet wurde */
	const notify = async (loginRaw: string, st: MonitoredStatus | null, channel: string, message: string): Promise<boolean> => {
		if (!st?.monitored) {
			return false;
		}

		const login = loginRaw.toLowerCase();
		const t = now();
		const last = notified.get(login);
		if (last !== undefined && t - last < NOTIFY_GAP) {
			return false;
		}

		sent = sent.filter(i => t - i < 60_000);
		if (sent.length >= MAX_PER_MINUTE) {
			return false;
		}

		notified.set(login, t);
		sent.push(t);
		await deps.say(noticeText(login, st.reason, channel, message)).catch(() => {});
		return true;
	};

	/** Nachschlagen + Hinweis */
	const handle = async (login: string, channel: string, message: string) => await notify(login, await lookup(login), channel, message);

	return { handle, lookup, notify };
};
