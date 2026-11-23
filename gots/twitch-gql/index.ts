import type { GotRegistryInstanceDefinition } from "supi-core";
import { GQL_PUBLIC_CLIENT_ID } from "../../utils/twitch-gql.ts";

// Supibots gots/twitch-gql braucht TWITCH_GQL_OAUTH/CLIENT_ID/VERSION/DEVICE_ID; hier die oeffentliche Client-ID
// ohne Login - BrowsePage_AllDirectories (topgames) geht anonym (geprueft 23.10.2026)
export default {
	name: "TwitchGQL",
	options: {
		method: "POST",
		prefixUrl: "https://gql.twitch.tv",
		allowAbsoluteUrls: false,
		responseType: "json",
		headers: {
			Accept: "*/*",
			"Accept-Language": "en-US",
			"Client-ID": GQL_PUBLIC_CLIENT_ID,
			"Content-Type": "text/plain;charset=UTF-8",
			Referer: "https://www.twitch.tv"
		}
	},
	parent: "Global"
} satisfies GotRegistryInstanceDefinition;
