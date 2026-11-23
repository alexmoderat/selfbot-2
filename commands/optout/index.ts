import { declare } from "../../classes/command.ts";
import { Filter } from "../../classes/filter.ts";

// Supibots commands/optout (mit parseGenericFilterOptions/handleGenericFilter aus Supibots utils/command-utils.ts):
// niemand kann den Command mit dir als Ziel ausfuehren. Ersetzt sb-v2s "lastseen optout" allgemein fuer alle
// Commands mit dem Flag "opt-out" (alexmoderat, 23.10.2026).
export default declare({
	Name: "optout",
	Aliases: ["unoptout"],
	Cooldown: 5000,
	Description: "Makes it so you cannot be the target of a command - the command will not be executed at all. For detailed usage, please check the extended help.",
	Usage: "optout <command|all> [channel:name] | unoptout <command|all> | optout id:<ID>",
	Flags: ["mention", "skip-banphrase"],
	Params: [
		{ name: "command", type: "string" },
		{ name: "channel", type: "string" },
		{ name: "id", type: "number" },
		{ name: "invocation", type: "string" },
		{ name: "platform", type: "string" }
	],
	Whitelist_Response: null,
	Code: async function optOut (context, ...args) {
		const { params, invocation } = context;
		const isEnable = (invocation === "optout");
		const verb = (isEnable) ? "opted out from" : "removed your opt-out from";

		let filter: Filter | null = null;
		const data = { command: null as string | null, invocation: null as string | null, channel: null as number | null, platform: null as number | null };

		if (typeof params.id === "number") {
			filter = Filter.get(params.id);
			if (!filter) {
				return { success: false, reply: `There is no filter with ID ${params.id}!` };
			}
			else if (filter.Type !== "Opt-out") {
				return { success: false, reply: `Invalid filter type provided! Re-check the filter ID.` };
			}
		}
		else {
			const commandName = params.command ?? args[0];
			if (!commandName) {
				return { success: false, reply: `A command (or "all" to optout globally) must be provided!` };
			}

			if (commandName !== "all") {
				const commandData = sb.Command.get(commandName);
				if (!commandData) {
					return { success: false, reply: `Command ${commandName} does not exist!` };
				}
				else if (!commandData.Flags.includes("opt-out")) {
					return { success: false, reply: "You cannot opt out from this command!" };
				}

				data.command = commandData.Name;
				// Alias angegeben -> nur dieser Aufruf (Supibots "Heuristik")
				if (commandData.Name !== commandName) {
					data.invocation = commandName;
				}
			}

			if (params.channel && params.platform) {
				return { success: false, reply: "Cannot specify both the channel and platform!" };
			}
			else if (params.channel) {
				const channelData = sb.Channel.get(params.channel.replace(/^#/, ""), context.platform);
				if (!channelData) {
					return { success: false, reply: `Channel ${params.channel} does not exist!` };
				}
				data.channel = channelData.ID;
			}
			else if (params.platform) {
				const platformData = sb.Platform.get(params.platform);
				if (!platformData) {
					return { success: false, reply: `Platform ${params.platform} does not exist!` };
				}
				data.platform = platformData.ID;
			}

			filter = Filter.getLocals("Opt-out", { user: context.user, command: data.command, invocation: data.invocation, includeInactive: true })
				.find(i => (
					i.User_Alias === context.user.ID
					&& i.Channel === data.channel
					&& i.Platform === data.platform
					&& i.Command === data.command
					&& i.Invocation === data.invocation
				)) ?? null;
		}

		let result: Filter;
		let location = "";
		if (filter) {
			if (filter.Issued_By !== context.user.ID) {
				return { success: false, reply: `You can't edit this filter - you didn't create it!` };
			}
			else if (filter.Active === isEnable) {
				const state = (isEnable) ? "enabled" : "disabled";
				return { success: false, reply: (typeof params.id === "number") ? `Your filter ID ${params.id} is already ${state}!` : `This combination is already ${state}!` };
			}

			await filter.toggle();
			result = filter;
		}
		else {
			if (!isEnable) {
				return { success: false, reply: `You have not opted out from this combination before, so you can't ${invocation} just yet!` };
			}

			result = await Filter.create({
				Type: "Opt-out",
				User_Alias: context.user.ID,
				Issued_By: context.user.ID,
				Command: data.command,
				Channel: data.channel,
				Platform: data.platform,
				Invocation: data.invocation
			});

			if (params.channel) {
				location = ` in channel ${params.channel}`;
			}
			else if (params.platform) {
				location = ` in platform ${params.platform}`;
			}
		}

		const prefix = sb.Command.prefix;
		const commandString = (result.Command === null)
			? "all valid commands"
			: (result.Invocation !== null)
				? `command ${prefix}${result.Command} (only applies to alias ${prefix}${result.Invocation})`
				: `command ${prefix}${result.Command}`;

		return { success: true, reply: `Successfully ${verb} ${commandString}${location} (ID ${result.ID}).` };
	},
	Dynamic_Description: (prefix) => [
		"Opts you out of a specific command. While opted out, nobody can use it with you as the parameter.",
		"",
		`<code>${prefix}optout (command)</code> / <code>${prefix}optout command:randomline</code>`,
		`<code>${prefix}optout rl</code> - only that alias`,
		`<code>${prefix}optout all</code> - all current and future opt-outable commands`,
		`<code>${prefix}optout rl channel:(channel)</code> - only in that channel`,
		`<code>${prefix}unoptout (command)</code> / <code>${prefix}unoptout id:(ID)</code> - reverse it`
	]
});
