import { createServer } from "node:http";
import { pubsub } from "../singletons/pubsub.ts";
import { getRecent } from "../singletons/event-feed.ts";
import { getRecentActions } from "../singletons/moderation.ts";

// Interne API wie Supibots api/index.ts - nur 127.0.0.1, fuer Website/Statusseite (Block 9).
type ApiResult = { statusCode: number; data: unknown; };
type Handler = (url: URL) => ApiResult | Promise<ApiResult>;

const routes: Record<string, Handler> = {
	"/health": () => ({
		statusCode: 200,
		data: { status: "ok", uptime: process.uptime(), pubsub: pubsub.status() }
	}),
	"/command/list": () => ({
		statusCode: 200,
		data: [...sb.Command.data.values()].map(i => ({
			name: i.Name,
			aliases: i.Aliases,
			description: i.Description,
			cooldown: i.Cooldown,
			flags: i.Flags
		}))
	}),
	"/events": (url) => ({
		statusCode: 200,
		data: getRecent(Math.min(Number(url.searchParams.get("limit")) || 300, 300))
	}),
	"/mod-actions": () => ({
		statusCode: 200,
		data: getRecentActions()
	}),
	"/channel/list": () => ({
		statusCode: 200,
		data: [...sb.Channel.data.values()].map(i => ({
			id: i.ID,
			name: i.Name,
			platform: i.Platform.name,
			mode: i.Mode
		}))
	})
};

export default function initializeInternalApi (port: number) {
	const server = createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		const handler = routes[url.pathname] as Handler | undefined;

		const respond = (result: ApiResult) => {
			res.writeHead(result.statusCode, { "Content-Type": "application/json" });
			res.end(JSON.stringify({ statusCode: result.statusCode, data: result.data, timestamp: Date.now() }));
		};

		if (req.method !== "GET" || !handler) {
			respond({ statusCode: 404, data: null });
			return;
		}

		Promise.resolve(handler(url))
			.then(respond)
			.catch((e: unknown) => {
				console.warn("[api] Fehler", e);
				respond({ statusCode: 500, data: null });
			});
	});

	server.listen(port, "127.0.0.1");
	return server;
}
