import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import AsciiArtFilterModule from "./ascii-art-filter/index.ts";
import AutomodQueueModule from "./automod-queue/index.ts";
import BanphraseFilterModule from "./banphrase-filter/index.ts";
import DuplicateSpamModule from "./duplicate-spam/index.ts";
import LanguageModerationModule from "./language-moderation/index.ts";
import LowTrustModule from "./low-trust/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	AsciiArtFilterModule,
	AutomodQueueModule,
	BanphraseFilterModule,
	DuplicateSpamModule,
	LanguageModerationModule,
	LowTrustModule,
	ModActionsLogModule
];
