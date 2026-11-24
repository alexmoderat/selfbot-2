import path from "node:path";
import express from "express";
import swaggerUi from "swagger-ui-express";

import { createAuthRouter } from "./routes-auth.ts";
import { createDashboardRouter } from "./routes-dashboard.ts";
import { createPublicRouter } from "./routes-public.ts";
import { createV1Router } from "./routes-v1.ts";
import { createGithubRouter } from "./routes-github.ts";
import { createOpenApiSpec } from "./openapi.ts";
import { cleanExpiredSessions } from "./sessions.ts";
import { baseUrl } from "../utils/user-tokens.ts";

/**
 * Web-Server (Block 9), Nachfolger von sb-v2s auth-server.ts: OAuth, Dashboard, Status-/Statistikseiten, /v1-API.
 * Laeuft hinter nginx unter WEB_BASE_URL (Testphase: https://auth.alexmoderat.eu/selfbot, Prefix wird abgeschnitten);
 * die Seiten in public/ verwenden deshalb relative Pfade.
 */
const PUBLIC_DIR = path.resolve(import.meta.dirname, "public");

export const startWebServer = (port: number) => {
	const basePath = (() => {
		try {
			return new URL(baseUrl()).pathname.replace(/\/+$/, "");
		}
		catch {
			return "";
		}
	})();

	const app = express();
	app.set("trust proxy", "loopback");
	// Rohtext nur fuer den GitHub-Webhook (Signaturpruefung)
	app.use(express.json({
		verify: (req, _res, buf) => {
			if ((req as { url?: string; }).url?.startsWith("/github/")) {
				(req as { rawBody?: Buffer; }).rawBody = buf;
			}
		}
	}));
	app.use(express.static(PUBLIC_DIR, {
		etag: false,
		lastModified: false,
		extensions: ["html"],
		index: false,
		setHeaders: res => res.setHeader("Cache-Control", "no-store")
	}));
	app.use("/docs", swaggerUi.serve, swaggerUi.setup(createOpenApiSpec()));

	app.use(createAuthRouter(PUBLIC_DIR, basePath));
	app.use(createPublicRouter());
	app.use(createDashboardRouter());
	app.use(createV1Router());
	app.use(createGithubRouter());

	const server = app.listen(port, "127.0.0.1", () => {
		console.log(`[web] lauscht auf 127.0.0.1:${port} (${baseUrl() || "ohne WEB_BASE_URL"})`);
	});
	// Zusatz-Port nur lokal (WEB_COMPAT_PORT=3000): der 24/7-Stream (badges-stream.sh) oeffnete sb-v2s
	// http://localhost:3000/stats und haelt diese Adresse bis zum naechsten Stream-Zyklus im Speicher (24.10.2026)
	if (process.env.WEB_COMPAT_PORT) {
		app.listen(Number(process.env.WEB_COMPAT_PORT), "127.0.0.1", () => {
			console.log(`[web] zusaetzlich auf 127.0.0.1:${process.env.WEB_COMPAT_PORT} (alter sb-v2-Port)`);
		});
	}
	setInterval(() => void cleanExpiredSessions().catch(() => {}), 15 * 60_000).unref();
	return server;
};
