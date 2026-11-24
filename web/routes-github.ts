import crypto from "node:crypto";
import { Router, type Request } from "express";

import { sendAlert } from "../singletons/moderation.ts";
import { formatGithubEvent } from "../utils/github-events.ts";

/**
 * POST /github/webhook: GitHub-Webhook (Content type application/json, Secret GITHUB_WEBHOOK_SECRET). Prueft die Signatur
 * (X-Hub-Signature-256 ueber den Rohtext), dedupliziert ueber X-GitHub-Delivery und schickt den Text per Discord (sendAlert).
 * Ohne Secret antwortet die Route mit 503. Aus dem Live-Bot (api/github.js).
 */
const SEEN_MAX = 200;
const seen = new Set<string>();

export const validSignature = (secret: string | undefined, rawBody: Buffer | undefined, header: unknown) => {
	if (!secret || !rawBody || typeof header !== "string") {
		return false;
	}

	const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
	const a = Buffer.from(expected);
	const b = Buffer.from(header);
	return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const isDuplicate = (id: string | undefined) => {
	if (!id) {
		return false;
	}
	else if (seen.has(id)) {
		return true;
	}

	seen.add(id);
	if (seen.size > SEEN_MAX) {
		const oldest = seen.values().next().value;
		if (oldest !== undefined) {
			seen.delete(oldest);
		}
	}

	return false;
};

export const createGithubRouter = () => {
	const router = Router();
	router.post("/github/webhook", async (req: Request & { rawBody?: Buffer; }, res) => {
		const secret = process.env.GITHUB_WEBHOOK_SECRET;
		if (!secret) {
			res.status(503).json({ error: "webhook not configured" });
			return;
		}
		else if (!validSignature(secret, req.rawBody, req.get("x-hub-signature-256"))) {
			res.status(401).json({ error: "invalid signature" });
			return;
		}

		res.status(204).end();
		if (isDuplicate(req.get("x-github-delivery"))) {
			return;
		}

		const text = formatGithubEvent(req.get("x-github-event") ?? "", req.body);
		if (text) {
			await sendAlert(text).catch((e: unknown) => console.warn("[github] senden fehlgeschlagen", e));
		}
	});

	return router;
};
