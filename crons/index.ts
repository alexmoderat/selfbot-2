import type { CronDefinition } from "../classes/cron.ts";

import SightingCleanupCron from "./sighting-cleanup/index.ts";

export const cronDefinitions: CronDefinition[] = [
	SightingCleanupCron
];
