import { type GotRegistryInstanceDefinition } from "supi-core";

// Wie Supibot: wirft bei HTTP-Fehlern, Commands bekommen dann "Third party service failed! (ID ...)"
export default {
	name: "GenericAPI",
	options: (() => ({
		mutableDefaults: true,
		throwHttpErrors: true
	})),
	parent: "Global"
} satisfies GotRegistryInstanceDefinition;
