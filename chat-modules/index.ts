import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import AutomodQueueModule from "./automod-queue/index.ts";
import BanphraseFilterModule from "./banphrase-filter/index.ts";
import LowTrustModule from "./low-trust/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	AutomodQueueModule,
	BanphraseFilterModule,
	LowTrustModule,
	ModActionsLogModule
];
