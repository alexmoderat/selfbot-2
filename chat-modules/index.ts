import type { ChatModuleDefinition } from "../classes/chat-module.ts";

import AsciiArtFilterModule from "./ascii-art-filter/index.ts";
import AutomodQueueModule from "./automod-queue/index.ts";
import BanphraseFilterModule from "./banphrase-filter/index.ts";
import ChannelSuspensionModule from "./channel-suspension/index.ts";
import ChatConsoleLogModule from "./chat-console-log/index.ts";
import DiscordMirrorModule from "./discord-mirror/index.ts";
import DiscordScammerBotModule from "./discord-scammer-bot/index.ts";
import DuplicateSpamModule from "./duplicate-spam/index.ts";
import EmoteWaveBanModule from "./emote-wave-ban/index.ts";
import EventFeedCaptureModule from "./event-feed-capture/index.ts";
import FirstMessageBotModule from "./first-message-bot/index.ts";
import FollowAnnounceModule from "./follow-announce/index.ts";
import FollowProtectionModule from "./follow-protection/index.ts";
import LanguageModerationModule from "./language-moderation/index.ts";
import LiveDetectionModule from "./live-detection/index.ts";
import LowTrustModule from "./low-trust/index.ts";
import ModActionsLogModule from "./mod-actions-log/index.ts";
import ModAnniversaryModule from "./mod-anniversary/index.ts";
import MonitoredUserNoticeModule from "./monitored-user-notice/index.ts";
import NewAccountGuardModule from "./new-account-guard/index.ts";
import NotificationsModule from "./notifications/index.ts";
import PeakViewersModule from "./peak-viewers/index.ts";
import RaidNotifierModule from "./raid-notifier/index.ts";
import RaidProtectionModule from "./raid-protection/index.ts";
import RaidShoutoutModule from "./raid-shoutout/index.ts";
import RaidTrackingModule from "./raid-tracking/index.ts";
import SocialMediaScammerBotModule from "./social-media-scammer-bot/index.ts";
import StreamInfosRestoreModule from "./stream-infos-restore/index.ts";
import StreamStatusModule from "./stream-status/index.ts";
import SubAnnounceModule from "./sub-announce/index.ts";
import TriggerCommandsModule from "./trigger-commands/index.ts";
import UsernameEvaderBanModule from "./username-evader-ban/index.ts";
import ViewbotSellerBotModule from "./viewbot-seller-bot/index.ts";
import WatchStreakProgressModule from "./watch-streak-progress/index.ts";
import WatchStreakRecordModule from "./watch-streak-record/index.ts";
import WatchStreakRepostModule from "./watch-streak-repost/index.ts";
import WatchedUserNoticeModule from "./watched-user-notice/index.ts";

export const chatModuleDefinitions: ChatModuleDefinition[] = [
	AsciiArtFilterModule,
	AutomodQueueModule,
	BanphraseFilterModule,
	ChannelSuspensionModule,
	ChatConsoleLogModule,
	DiscordMirrorModule,
	DiscordScammerBotModule,
	DuplicateSpamModule,
	EmoteWaveBanModule,
	EventFeedCaptureModule,
	FirstMessageBotModule,
	FollowAnnounceModule,
	FollowProtectionModule,
	LanguageModerationModule,
	LiveDetectionModule,
	LowTrustModule,
	ModActionsLogModule,
	ModAnniversaryModule,
	MonitoredUserNoticeModule,
	NewAccountGuardModule,
	NotificationsModule,
	PeakViewersModule,
	RaidNotifierModule,
	RaidProtectionModule,
	RaidShoutoutModule,
	RaidTrackingModule,
	SocialMediaScammerBotModule,
	StreamInfosRestoreModule,
	StreamStatusModule,
	SubAnnounceModule,
	TriggerCommandsModule,
	UsernameEvaderBanModule,
	ViewbotSellerBotModule,
	WatchStreakProgressModule,
	WatchStreakRecordModule,
	WatchStreakRepostModule,
	WatchedUserNoticeModule
];
