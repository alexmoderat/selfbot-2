import type { CommandDefinition } from "../classes/command.ts";

import AutobanCommand from "./autoban/index.ts";
import BanphrasesCommand from "./banphrases/index.ts";
import DebugCommand from "./debug/index.ts";
import FollowprotectionCommand from "./followprotection/index.ts";
import LangmodCommand from "./langmod/index.ts";
import ModerationCommand from "./moderation/index.ts";
import PingCommand from "./ping/index.ts";

export const commandDefinitions: CommandDefinition[] = [
	AutobanCommand,
	BanphrasesCommand,
	DebugCommand,
	FollowprotectionCommand,
	LangmodCommand,
	ModerationCommand,
	PingCommand
];
