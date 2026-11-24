import { defineCron } from "../../classes/cron.ts";
import { sendAlert } from "../../singletons/moderation.ts";
import { formatApiEvent, latestId, newEvents, type ApiEvent } from "../../utils/github-events.ts";

/**
 * Meldet neue Sterne, Forks, Issues, PRs und Releases beobachteter GitHub-Repos per Discord. Polling der oeffentlichen
 * Events-API (kein Admin-Zugriff fuer einen Webhook noetig, ETag-Abfragen zaehlen nicht gegen das Limit von 60/h).
 * Erster Lauf nach dem Start setzt nur den Stand. GITHUB_WATCH_REPOS: Komma-Liste "owner/repo" (Standard
 * EEVA-inc/Moltorino, leer = aus), optional GITHUB_TOKEN.
 */
const MAX_MESSAGES_PER_RUN = 5;

export const watchedRepos = (raw = process.env.GITHUB_WATCH_REPOS ?? "EEVA-inc/Moltorino") => raw
	.split(",")
	.map(i => i.trim())
	.filter(i => /^[\w.-]+\/[\w.-]+$/.test(i));

const state = new Map<string, { lastId: string | null; etag: string | null; }>();

export default defineCron({
	name: "github-watch",
	expression: "30 */5 * * * *",
	description: "Announces new stars, forks, issues, pull requests and releases of watched GitHub repos.",
	code: async function githubWatch () {
		for (const repo of watchedRepos()) {
			const s = state.get(repo) ?? { lastId: null, etag: null };
			const headers: Record<string, string> = { "User-Agent": "selfbot-github-watch", Accept: "application/vnd.github+json" };
			if (s.etag) {
				headers["If-None-Match"] = s.etag;
			}
			if (process.env.GITHUB_TOKEN) {
				headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
			}

			const response = await core.Got.get("Global")<ApiEvent[]>({
				url: `https://api.github.com/repos/${repo}/events?per_page=30`,
				headers,
				responseType: "json"
			}).catch(() => null);
			if (!response || response.statusCode === 304) {
				continue;
			}
			else if (!response.ok) {
				console.warn(`[github-watch] ${repo}: HTTP ${response.statusCode}`);
				continue;
			}

			const events = response.body;
			const fresh = newEvents(events, s.lastId);
			state.set(repo, { lastId: latestId(events, s.lastId ?? "0"), etag: (response.headers?.etag as string | undefined) ?? null });
			for (const text of fresh.map(formatApiEvent).filter((i): i is string => Boolean(i)).slice(-MAX_MESSAGES_PER_RUN)) {
				await sendAlert(text).catch((e: unknown) => console.warn("[github-watch] senden fehlgeschlagen", e));
			}
		}
	}
});
