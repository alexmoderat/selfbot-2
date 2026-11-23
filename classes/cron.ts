import { CronJob } from "cron";

// Wie Supibots crons/index.ts (CronWrapper): eine Definition pro Cron-Ordner.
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
					return;
				}

				this.#running = true;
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
