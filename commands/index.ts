import type { CommandDefinition } from "../classes/command.ts";

import AutobanCommand from "./autoban/index.ts";
import BanCommand from "./ban/index.ts";
import BancheckCommand from "./bancheck/index.ts";
import BanphrasesCommand from "./banphrases/index.ts";
import CrossbanCommand from "./crossban/index.ts";
import CrossbanoptinCommand from "./crossbanoptin/index.ts";
import DebugCommand from "./debug/index.ts";
import FollowprotectionCommand from "./followprotection/index.ts";
import IsbannedCommand from "./isbanned/index.ts";
import LangmodCommand from "./langmod/index.ts";
import MassbanCommand from "./massban/index.ts";
import ModerationCommand from "./moderation/index.ts";
import PingCommand from "./ping/index.ts";

export const commandDefinitions: CommandDefinition[] = [
	AutobanCommand,
	BanCommand,
	BancheckCommand,
	BanphrasesCommand,
	CrossbanCommand,
	CrossbanoptinCommand,
	DebugCommand,
	FollowprotectionCommand,
	IsbannedCommand,
	LangmodCommand,
	MassbanCommand,
	ModerationCommand,
	PingCommand
];
