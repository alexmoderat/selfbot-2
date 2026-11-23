import type { CronDefinition } from "../classes/cron.ts";

import LiveRecordCron from "./live-record/index.ts";
import SightingCleanupCron from "./sighting-cleanup/index.ts";
import StreamerStreakCron from "./streamer-streak/index.ts";
import TimersCron from "./timers/index.ts";

export const cronDefinitions: CronDefinition[] = [
	LiveRecordCron,
	SightingCleanupCron,
	StreamerStreakCron,
	TimersCron
];
