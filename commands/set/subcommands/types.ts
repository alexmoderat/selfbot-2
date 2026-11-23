import type { Context, StrictResult } from "../../../classes/command.ts";

// Wie Supibots set-Unterbefehle: "arguments" bekommt die restlichen Woerter, "ID" einzelne numerische IDs
type BaseSubcommand = {
	name: string;
	aliases: string[];
	description: string;
	flags: {
		pipe: boolean;
		ownerOnly?: boolean;
	};
};

export type ArgumentsSubcommand = BaseSubcommand & {
	parameter: "arguments";
	set?: (context: Context, ...args: string[]) => Promise<StrictResult>;
	unset?: (context: Context, ...args: string[]) => Promise<StrictResult>;
};

export type IdSubcommand = BaseSubcommand & {
	parameter: "ID";
	set?: (context: Context, id: number) => Promise<StrictResult>;
	unset?: (context: Context, id: number) => Promise<StrictResult>;
	/** Fuer "unset reminder last" */
	getLastID?: (context: Context) => Promise<number | null>;
	/** Fuer "unset reminder from:(user)" */
	userSpecificUnset?: (context: Context, from: string) => Promise<StrictResult>;
};

export type SetSubcommand = ArgumentsSubcommand | IdSubcommand;
