import { declare } from "../../classes/command.ts";
import * as customCommands from "../../singletons/custom-commands.ts";

/**
 * Wie oft ein Command benutzt wurde, im Channel und ueberall (ninou2, 28.10.2026: "the command : !howmany !hm",
 * Antwort "the command !csi has been used in @ninou2 chat : [500 times] , Global use : [610 times]" - woertlich).
 * Gezaehlt werden alle Aufrufe samt Aliasen aus Command_Execution (seit 23.10.2026; sb-v2 hat keine Zahlen gesammelt).
 */
export const formatHowMany = (shown: string, channelName: string, inChannel: number, global: number) => (
	`the command ${shown} has been used in @${channelName} chat : [${inChannel} times] , Global use : [${global} times]`
);

const count = async (command: string, channelId: number | null) => {
	const rows = await core.Query.getRecordset<{ Total: number; }[]>(rs => {
		rs.select("COUNT(*) AS Total")
			.from("selfbot2_core", "Command_Execution")
			.where("Command = %s", command);
		if (channelId !== null) {
			rs.where("Channel = %n", channelId);
		}
		return rs;
	});
	return Number(rows[0]?.Total ?? 0);
};

export default declare({
	Name: "howmany",
	Aliases: ["hm"],
	Cooldown: 5000,
	Description: "Shows how often a command has been used in this channel and globally.",
	Usage: "howmany <command>",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function howMany (context, input) {
		const channel = context.channel;
		const display = context.displayName;
		if (!channel) {
			return { success: false, reply: "This command only works in a channel." };
		}

		const name = input?.toLowerCase().replace(/^!/, "");
		if (!input || !name) {
			return { success: false, reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} <command>` };
		}

		const builtIn = sb.Command.get(name);
		if (builtIn) {
			const [inChannel, global] = await Promise.all([count(builtIn.Name, channel.ID), count(builtIn.Name, null)]);
			return { reply: formatHowMany(input, channel.Name, inChannel, global) };
		}

		// Custom Commands gibt es nur in diesem Channel - Name wie in custom-commands.resolve()
		const custom = await customCommands.get(channel, `!${name}`);
		if (custom) {
			const uses = await count(`custom:${channel.ID}:${name}`, channel.ID);
			return { reply: formatHowMany(input, channel.Name, uses, uses) };
		}

		return { success: false, reply: `@${display}, there's no command called ${input}.` };
	},
	Dynamic_Description: null
});
