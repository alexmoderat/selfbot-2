/**
 * GitHub-Events -> Chat-/Discord-Text (aus dem Live-Bot, Meldungen wie bei PotatBotat). null fuer alles Uninteressante
 * (Pushes, Schliessen/Aendern von Issues, entfernte Sterne ...). Dazu die Aufbereitung der Events-API fuer github-watch.
 */
type Payload = {
	action?: string;
	repository?: { full_name?: string; };
	sender?: { login?: string; };
	issue?: { number?: number; title?: string; };
	pull_request?: { number?: number; title?: string; merged?: boolean; };
	release?: { name?: string; tag_name?: string; };
};

export const formatGithubEvent = (event: string, payload: Payload | null | undefined): string | null => {
	const repo = payload?.repository?.full_name;
	const who = payload?.sender?.login;
	if (!payload || !repo || !who) {
		return null;
	}

	switch (event) {
		case "star":
			return (payload.action === "created") ? `⭐ New star on '${repo}' by ${who}` : null;
		case "fork":
			return `🍴 '${repo}' was forked by ${who}`;
		case "issues":
			return (payload.action === "opened") ? `🐛 New issue on '${repo}' by ${who}: #${payload.issue?.number} ${payload.issue?.title}` : null;
		case "pull_request":
			if (payload.action === "opened") {
				return `🔀 New pull request on '${repo}' by ${who}: #${payload.pull_request?.number} ${payload.pull_request?.title}`;
			}

			return (payload.action === "closed" && payload.pull_request?.merged) ? `✅ Pull request merged on '${repo}': #${payload.pull_request?.number} ${payload.pull_request?.title}` : null;
		case "release":
			return (payload.action === "published") ? `🚀 New release on '${repo}': ${payload.release?.name || payload.release?.tag_name}` : null;
		case "issue_comment":
			return (payload.action === "created") ? `💬 ${who} commented on '${repo}' #${payload.issue?.number}: ${payload.issue?.title}` : null;
		default:
			return null;
	}
};

export type ApiEvent = { id: string; type: string; payload?: Payload; repo?: { name?: string; }; actor?: { login?: string; }; };

const EVENT_NAMES: Record<string, string> = {
	WatchEvent: "star",
	ForkEvent: "fork",
	IssuesEvent: "issues",
	PullRequestEvent: "pull_request",
	ReleaseEvent: "release",
	IssueCommentEvent: "issue_comment"
};

export const formatApiEvent = (event: ApiEvent): string | null => {
	const name = EVENT_NAMES[event.type];
	if (!name) {
		return null;
	}

	const action = (event.type === "WatchEvent") ? "created" : event.payload?.action;
	return formatGithubEvent(name, {
		...event.payload,
		action,
		repository: { full_name: event.repo?.name },
		sender: { login: event.actor?.login }
	});
};

/** Neue Events seit lastId, aelteste zuerst. lastId null = Erstlauf: nur den Stand merken. */
export const newEvents = (events: ApiEvent[] | unknown, lastId: string | null): ApiEvent[] => {
	if (lastId === null || !Array.isArray(events)) {
		return [];
	}

	return (events as ApiEvent[])
		.filter(e => BigInt(e.id) > BigInt(lastId))
		.sort((a, b) => (BigInt(a.id) < BigInt(b.id)) ? -1 : 1);
};

export const latestId = (events: ApiEvent[] | unknown, fallback: string): string => {
	if (!Array.isArray(events) || events.length === 0) {
		return fallback;
	}

	return (events as ApiEvent[]).reduce((max, e) => (BigInt(e.id) > BigInt(max)) ? e.id : max, (events as ApiEvent[])[0].id);
};
