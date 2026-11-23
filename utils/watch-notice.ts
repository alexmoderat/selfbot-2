import { clip, redactDomains } from "./redact-message.ts";

/**
 * Meldung fuer beobachtete Accounts (!watchalert), aus sb-v2s v2/utils/watch-notice.ts: jede Nachricht im Mod-Log,
 * aber gedrosselt - pro Account und Channel hoechstens eine Meldung in 30 Minuten, insgesamt hoechstens 10 pro Minute.
 */
export type WatchNoticeDeps = { say (text: string): Promise<unknown>; now?: () => number; };

const GAP = 30 * 60_000;
const MAX_PER_MINUTE = 10;
const MAX_KEYS = 5000;

export const watchNoticeText = (login: string, reason: string | null, channel: string, message: string) => (
	`👀 @${login} (watched${(reason) ? `: ${clip(reason, 60)}` : ""}) in #${channel}: "${clip(redactDomains(message), 120)}"`
);

export const createWatchNotifier = (deps: WatchNoticeDeps) => {
	const now = deps.now ?? Date.now;
	const last = new Map<string, number>();
	let sent: number[] = [];

	/** true, wenn eine Meldung gesendet wurde */
	const handle = async (login: string, reason: string | null, channel: string, message: string): Promise<boolean> => {
		const t = now();
		const key = `${login.toLowerCase()}#${channel}`;
		const previous = last.get(key);
		if (previous !== undefined && t - previous < GAP) {
			return false;
		}

		sent = sent.filter(i => t - i < 60_000);
		if (sent.length >= MAX_PER_MINUTE) {
			return false;
		}

		if (last.size >= MAX_KEYS) {
			last.delete(last.keys().next().value as string);
		}
		last.set(key, t);
		sent.push(t);
		await deps.say(watchNoticeText(login, reason, channel, message)).catch(() => {});
		return true;
	};

	return { handle };
};
