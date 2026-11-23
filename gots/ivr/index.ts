import type { GotRegistryInstanceDefinition } from "supi-core";

// Wie Supibots gots/ivr: api.ivr.fi (User-Daten inkl. Logo/Banner/Erstelldatum, ohne Twitch-Token)
export default {
	name: "IVR",
	options: {
		prefixUrl: "https://api.ivr.fi",
		allowAbsoluteUrls: false
	},
	parent: "Global"
} satisfies GotRegistryInstanceDefinition;
