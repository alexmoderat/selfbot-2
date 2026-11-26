import type { CronDefinition } from "../classes/cron.ts";

import AutoJoinCron from "./auto-join/index.ts";
import BadgeWatchCron from "./badge-watch/index.ts";
import BanCheckCron from "./ban-check/index.ts";
import BanWatchCron from "./ban-watch/index.ts";
import BotPromoCron from "./bot-promo/index.ts";
import ChangelogWatchCron from "./changelog-watch/index.ts";
import CommandSelftestCron from "./command-selftest/index.ts";
import DiskWatchCron from "./disk-watch/index.ts";
import EventWatchCron from "./event-watch/index.ts";
import FakeLiveWatchCron from "./fake-live-watch/index.ts";
import GithubWatchCron from "./github-watch/index.ts";
import JustlogSyncCron from "./justlog-sync/index.ts";
import LiveRecordCron from "./live-record/index.ts";
import ModLeaderboardCron from "./mod-leaderboard/index.ts";
import NotifyResyncCron from "./notify-resync/index.ts";
import RoleCrawlCron from "./role-crawl/index.ts";
import RoleDiscoverCron from "./role-discover/index.ts";
import SmartboxWatchCron from "./smartbox-watch/index.ts";
import StreamerStreakCron from "./streamer-streak/index.ts";
import TimersCron from "./timers/index.ts";
import TweetNotifyCron from "./tweet-notify/index.ts";
import WatchtimeCron from "./watchtime/index.ts";

export const cronDefinitions: CronDefinition[] = [
	AutoJoinCron,
	BadgeWatchCron,
	BanCheckCron,
	BanWatchCron,
	BotPromoCron,
	ChangelogWatchCron,
	CommandSelftestCron,
	DiskWatchCron,
	EventWatchCron,
	FakeLiveWatchCron,
	GithubWatchCron,
	JustlogSyncCron,
	LiveRecordCron,
	ModLeaderboardCron,
	NotifyResyncCron,
	RoleCrawlCron,
	RoleDiscoverCron,
	SmartboxWatchCron,
	StreamerStreakCron,
	TimersCron,
	TweetNotifyCron,
	WatchtimeCron
];
