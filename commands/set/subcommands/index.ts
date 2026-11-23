import LocationSubcommand from "./location.ts";
import ReminderSubcommand from "./reminder.ts";
import SuggestionSubcommand from "./suggestion.ts";
import type { SetSubcommand } from "./types.ts";

// Supibots set kennt viele weitere Typen (birthday, osrs-username, ...) - sie kommen mit ihren Features dazu
export const subcommands: SetSubcommand[] = [
	LocationSubcommand,
	ReminderSubcommand,
	SuggestionSubcommand
];
