import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import BanphraseFilterModule from "./banphrase-filter/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	BanphraseFilterModule,
	ModActionsLogModule
];
