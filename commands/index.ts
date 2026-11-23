import type { CommandDefinition } from "../classes/command.ts";

import AutobanCommand from "./autoban/index.ts";
import BanCommand from "./ban/index.ts";
import BancheckCommand from "./bancheck/index.ts";
import BanphrasesCommand from "./banphrases/index.ts";
import BansleaderboardCommand from "./bansleaderboard/index.ts";
import BanstatsCommand from "./banstats/index.ts";
import BpstatsCommand from "./bpstats/index.ts";
import CrossbanCommand from "./crossban/index.ts";
import CrossbanoptinCommand from "./crossbanoptin/index.ts";
import DebugCommand from "./debug/index.ts";
import FollowprotectionCommand from "./followprotection/index.ts";
import IsbannedCommand from "./isbanned/index.ts";
import LangmodCommand from "./langmod/index.ts";
import MassbanCommand from "./massban/index.ts";
import ModcountCommand from "./modcount/index.ts";
import ModerationCommand from "./moderation/index.ts";
import ModsCommand from "./mods/index.ts";
import PingCommand from "./ping/index.ts";
import SightingsCommand from "./sightings/index.ts";
import WhenbotbansCommand from "./whenbotbans/index.ts";

export const commandDefinitions: CommandDefinition[] = [
	AutobanCommand,
	BanCommand,
	BancheckCommand,
	BanphrasesCommand,
	BansleaderboardCommand,
	BanstatsCommand,
	BpstatsCommand,
	CrossbanCommand,
	CrossbanoptinCommand,
	DebugCommand,
	FollowprotectionCommand,
	IsbannedCommand,
	LangmodCommand,
	MassbanCommand,
	ModcountCommand,
	ModerationCommand,
	ModsCommand,
	PingCommand,
	SightingsCommand,
	WhenbotbansCommand
];
