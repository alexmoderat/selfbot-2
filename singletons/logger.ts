import { SupiDate } from "supi-core";

type CommandExecutionLog = {
	User_Alias: number;
	Command: string;
	Platform: number;
	Executed: SupiDate;
	Channel: number | null;
	Success: boolean;
	Invocation: string;
	Arguments: string | null;
	Result: string | null;
	Execution_Time: number | null;
};

type ErrorLogOptions = {
	origin?: "Internal" | "External";
	context?: unknown;
	arguments?: unknown;
};

const stringify = (value: unknown): string | null => {
	if (value === undefined) {
		return null;
	}

	try {
		return JSON.stringify(value);
	}
	catch {
		return String(value);
	}
};

// Wie Supibots singletons/logger.ts, aber ohne Batch-Cron: Command-Ausfuehrungen werden
// direkt geschrieben (fire-and-forget), Fehler bekommen eine ID fuer die Chat-Antwort.
export const logger = {
	logCommandExecution (data: CommandExecutionLog): void {
		void (async () => {
			const row = await core.Query.getRow("selfbot2_core", "Command_Execution");
			row.setValues({
				...data,
				Result: data.Result?.slice(0, 1000) ?? null
			});
			await row.save({ skipLoad: true });
		})().catch((e: unknown) => {
			console.warn("Command_Execution-Log fehlgeschlagen", e);
		});
	},

	async logError (type: string, error: Error, options: ErrorLogOptions = {}): Promise<number | null> {
		try {
			const row = await core.Query.getRow("selfbot2_core", "Error");
			row.setValues({
				Type: type,
				Origin: options.origin ?? null,
				Message: error.message.slice(0, 2000),
				Stack: error.stack?.slice(0, 5000) ?? null,
				Context: stringify(options.context),
				Arguments: stringify(options.arguments),
				Timestamp: new SupiDate()
			});

			const result = await row.save({ skipLoad: true });
			if (result && !Array.isArray(result) && "insertId" in result) {
				return Number(result.insertId);
			}

			return null;
		}
		catch (e) {
			console.error("Fehler-Log fehlgeschlagen", { original: error, logError: e });
			return null;
		}
	}
};
