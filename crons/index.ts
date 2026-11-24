import type { CronDefinition } from "../classes/cron.ts";

import AutostatusCron from "./autostatus/index.ts";
import BanCheckCron from "./ban-check/index.ts";
import BanWatchCron from "./ban-watch/index.ts";
import BotPromoCron from "./bot-promo/index.ts";
import DiskWatchCron from "./disk-watch/index.ts";
import FakeLiveWatchCron from "./fake-live-watch/index.ts";
import JustlogSyncCron from "./justlog-sync/index.ts";
import LiveRecordCron from "./live-record/index.ts";
import ModLeaderboardCron from "./mod-leaderboard/index.ts";
import NotifyResyncCron from "./notify-resync/index.ts";
import SightingCleanupCron from "./sighting-cleanup/index.ts";
import SmartboxWatchCron from "./smartbox-watch/index.ts";
import StreamerStreakCron from "./streamer-streak/index.ts";
import TimersCron from "./timers/index.ts";
import WatchtimeCron from "./watchtime/index.ts";

export const cronDefinitions: CronDefinition[] = [
	AutostatusCron,
	BanCheckCron,
	BanWatchCron,
	BotPromoCron,
	DiskWatchCron,
	FakeLiveWatchCron,
	JustlogSyncCron,
	LiveRecordCron,
	ModLeaderboardCron,
	NotifyResyncCron,
	SightingCleanupCron,
	SmartboxWatchCron,
	StreamerStreakCron,
	TimersCron,
	WatchtimeCron
];
