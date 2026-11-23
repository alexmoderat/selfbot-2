import type { GotRegistryInstanceDefinition } from "supi-core";

export default {
	name: "Global",
	options: {
		responseType: "json",
		throwHttpErrors: false,
		retry: {
			limit: 2,
			methods: ["GET", "PUT", "HEAD", "DELETE", "OPTIONS", "TRACE"]
		},
		timeout: {
			request: 10_000
		},
		headers: {
			"User-Agent": "selfbot (alexmoderat) - Supibot-style Twitch bot"
		}
	},
	parent: null
} satisfies GotRegistryInstanceDefinition;
