import type { CronDefinition } from "../classes/cron.ts";

import BanWatchCron from "./ban-watch/index.ts";
import FakeLiveWatchCron from "./fake-live-watch/index.ts";
import LiveRecordCron from "./live-record/index.ts";
import NotifyResyncCron from "./notify-resync/index.ts";
import SightingCleanupCron from "./sighting-cleanup/index.ts";
import StreamerStreakCron from "./streamer-streak/index.ts";
import TimersCron from "./timers/index.ts";

export const cronDefinitions: CronDefinition[] = [
	BanWatchCron,
	FakeLiveWatchCron,
	LiveRecordCron,
	NotifyResyncCron,
	SightingCleanupCron,
	StreamerStreakCron,
	TimersCron
];
