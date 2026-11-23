import type { GotRegistryInstanceDefinition } from "supi-core";
import { getAppToken } from "../../platforms/twitch-utils.ts";

// Helix mit dem App-Token - EventSub-Webhook-Abos laufen nur ueber App-Tokens
export default {
	name: "HelixApp",
	options: {
		prefixUrl: "https://api.twitch.tv/helix",
		allowAbsoluteUrls: false,
		timeout: {
			request: 5000
		},
		hooks: {
			beforeRequest: [
				async (options) => {
					// Erst beim Aufruf pruefen, damit der Bot auch ohne Twitch-Daten (nur Net-Konsole) startet
					if (!process.env.TWITCH_CLIENT_ID) {
						throw new Error("Missing TWITCH_CLIENT_ID");
					}

					options.headers["client-id"] = process.env.TWITCH_CLIENT_ID;
					options.headers.authorization = `Bearer ${await getAppToken()}`;
				}
			]
		}
	},
	parent: "Global"
} satisfies GotRegistryInstanceDefinition;
