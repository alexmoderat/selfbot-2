import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import AsciiArtFilterModule from "./ascii-art-filter/index.ts";
import AutomodQueueModule from "./automod-queue/index.ts";
import BanphraseFilterModule from "./banphrase-filter/index.ts";
import ChannelSuspensionModule from "./channel-suspension/index.ts";
import DiscordScammerBotModule from "./discord-scammer-bot/index.ts";
import DuplicateSpamModule from "./duplicate-spam/index.ts";
import FirstMessageBotModule from "./first-message-bot/index.ts";
import FollowProtectionModule from "./follow-protection/index.ts";
import LanguageModerationModule from "./language-moderation/index.ts";
import LiveDetectionModule from "./live-detection/index.ts";
import LowTrustModule from "./low-trust/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";
import NewAccountGuardModule from "./new-account-guard/index.ts";
import NotificationsModule from "./notifications/index.ts";
import PeakViewersModule from "./peak-viewers/index.ts";
import RaidNotifierModule from "./raid-notifier/index.ts";
import RaidProtectionModule from "./raid-protection/index.ts";
import RaidTrackingModule from "./raid-tracking/index.ts";
import SocialMediaScammerBotModule from "./social-media-scammer-bot/index.ts";
import StreamInfosRestoreModule from "./stream-infos-restore/index.ts";
import StreamStatusModule from "./stream-status/index.ts";
import TriggerCommandsModule from "./trigger-commands/index.ts";
import UsernameEvaderBanModule from "./username-evader-ban/index.ts";
import ViewbotSellerBotModule from "./viewbot-seller-bot/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	AsciiArtFilterModule,
	AutomodQueueModule,
	BanphraseFilterModule,
	ChannelSuspensionModule,
	DiscordScammerBotModule,
	DuplicateSpamModule,
	FirstMessageBotModule,
	FollowProtectionModule,
	LanguageModerationModule,
	LiveDetectionModule,
	LowTrustModule,
	ModActionsLogModule,
	NewAccountGuardModule,
	NotificationsModule,
	PeakViewersModule,
	RaidNotifierModule,
	RaidProtectionModule,
	RaidTrackingModule,
	SocialMediaScammerBotModule,
	StreamInfosRestoreModule,
	StreamStatusModule,
	TriggerCommandsModule,
	UsernameEvaderBanModule,
	ViewbotSellerBotModule
];
