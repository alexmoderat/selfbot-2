import type { CommandDefinition } from "../classes/command.ts";

import BanphrasesCommand from "./banphrases/index.ts";
import ModerationCommand from "./moderation/index.ts";
import PingCommand from "./ping/index.ts";

export const commandDefinitions: CommandDefinition[] = [
	BanphrasesCommand,
	ModerationCommand,
	PingCommand
];
