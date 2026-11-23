import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import BanphraseFilterModule from "./banphrase-filter/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	BanphraseFilterModule
];
