import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import AsciiArtFilterModule from "./ascii-art-filter/index.ts";
import AutomodQueueModule from "./automod-queue/index.ts";
import BanphraseFilterModule from "./banphrase-filter/index.ts";
import DuplicateSpamModule from "./duplicate-spam/index.ts";
import FollowProtectionModule from "./follow-protection/index.ts";
import LanguageModerationModule from "./language-moderation/index.ts";
import LowTrustModule from "./low-trust/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";
import NewAccountGuardModule from "./new-account-guard/index.ts";
import RaidProtectionModule from "./raid-protection/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	AsciiArtFilterModule,
	AutomodQueueModule,
	BanphraseFilterModule,
	DuplicateSpamModule,
	FollowProtectionModule,
	LanguageModerationModule,
	LowTrustModule,
	ModActionsLogModule,
	NewAccountGuardModule,
	RaidProtectionModule
];
