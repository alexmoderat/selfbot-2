import type { CommandDefinition } from "../classes/command.ts";

import PingCommand from "./ping/index.ts";

export const commandDefinitions: CommandDefinition[] = [
	PingCommand
];
