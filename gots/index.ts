import type { GotRegistryInstanceDefinition } from "supi-core";

import GlobalGot from "./global/index.ts";
import GenericAPIGot from "./generic-api/index.ts";
import HelixGot from "./helix/index.ts";
import HelixAppGot from "./helix-app/index.ts";
import IvrGot from "./ivr/index.ts";
import KickGot from "./kick/index.ts";
import KickAppGot from "./kick-app/index.ts";
import TwitchGQLGot from "./twitch-gql/index.ts";

export const definitions = [
	GlobalGot,
	GenericAPIGot,
	HelixGot,
	HelixAppGot,
	IvrGot,
	KickGot,
	KickAppGot,
	TwitchGQLGot
] satisfies GotRegistryInstanceDefinition[];
