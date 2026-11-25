import { CronJob } from "cron";

// Wie Supibots crons/index.ts (CronWrapper): eine Definition pro Cron-Ordner.
/** Nach so langer Laufzeit gilt ein Cron-Lauf als haengend */
const MAX_RUN_MS = 5 * 60_000;

export type CronDefinition = {
	name: string;
	expression: string;
	description: string;
	code: (this: CronWrapper) => void | Promise<void>;
};

export class CronWrapper {
	readonly name: string;
	readonly description: string;
	readonly expression: string;
	readonly job: CronJob;
	#running = false;
	#startedAt = 0;

	constructor (definition: CronDefinition) {
		this.name = definition.name;
		this.description = definition.description;
		this.expression = definition.expression;

		const code = definition.code.bind(this);
		this.job = CronJob.from({
			cronTime: definition.expression,
			onTick: async () => {
				// Ein Lauf gleichzeitig, sonst stapeln sich langsame Crons
				if (this.#running) {
					// Haengt ein Lauf (z.B. eine Anfrage ohne Antwort), blockiert er sonst alle weiteren fuer immer
					if (Date.now() - this.#startedAt < MAX_RUN_MS) {
						return;
					}

					console.warn(`Cron haengt seit ${Math.round((Date.now() - this.#startedAt) / 1000)} s, neuer Lauf wird trotzdem gestartet`, { cron: this.name });
				}

				this.#running = true;
				this.#startedAt = Date.now();
				try {
					await code();
				}
				catch (e) {
					console.warn("Cron-Fehler", { cron: this.name, error: e });
				}
				finally {
					this.#running = false;
				}
			},
			start: true
		});
	}

	stop () {
		void this.job.stop();
	}
}

export function defineCron (definition: CronDefinition): CronDefinition {
	return definition;
}
