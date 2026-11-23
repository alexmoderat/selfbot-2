import { declare } from "../../classes/command.ts";
import { subcommands } from "./subcommands/index.ts";

export default declare({
	Name: "set",
	Aliases: ["unset"],
	Cooldown: 5000,
	Description: "Sets/unsets certain variables within the bot. Check the extended help for full info.",
	Usage: "set <type> (value) | unset <type> (value)",
	Flags: ["mention", "pipe"],
	Params: [
		{ name: "from", type: "string" }
	],
	Whitelist_Response: null,
	Code: (async function set (context, typeInput, ...args) {
		if (!typeInput) {
			return {
				success: false,
				reply: "No type provided!"
			};
		}

		const invocation = (context.invocation === "unset") ? "unset" : "set";
		const type = typeInput.toLowerCase();

		const target = subcommands.find(i => type === i.name || i.aliases.includes(type));
		if (!target) {
			return {
				success: false,
				reply: "Invalid type provided!"
			};
		}
		else if (typeof target[invocation] !== "function") {
			return {
				success: false,
				reply: `You cannot ${invocation} the type ${type}!`
			};
		}

		const permissions = await context.getUserPermissions();
		if (target.flags.ownerOnly && !permissions.administrator && !permissions.channelOwner) {
			return {
				success: false,
				reply: `Only channel owners and administrators can work with the type "${type}"!`
			};
		}

		if (target.parameter === "arguments") {
			const callback = target[invocation];
			return (callback) ? await callback(context, ...args) : { success: false, reply: "Invalid type provided!" };
		}

		if (invocation === "unset" && context.params.from && target.userSpecificUnset) {
			return await target.userSpecificUnset(context, context.params.from);
		}

		const callback = target[invocation];
		if (!callback) {
			return { success: false, reply: "Invalid type provided!" };
		}
		else if (args.length === 0) {
			return {
				success: false,
				reply: "At least one item must be provided!"
			};
		}

		let ids = args.map(Number).filter(Boolean);
		if (args[0] === "last") {
			if (!target.getLastID) {
				return {
					success: false,
					reply: `You cannot use the keyword "last" while ${invocation}ting a ${type}!`
				};
			}

			const lastID = await target.getLastID(context);
			if (typeof lastID !== "number") {
				return {
					success: false,
					reply: `You don't have any active ${type}s to be ${invocation}!`
				};
			}

			ids = [lastID];
		}

		if (ids.length === 0) {
			return {
				success: false,
				reply: "No valid numeric IDs provided!"
			};
		}
		else if (ids.length > 1 && invocation === "set") {
			return {
				success: false,
				reply: "Cannot set more than one item at a time!"
			};
		}

		const results = [];
		for (const id of ids) {
			if (!core.Utils.isValidInteger(id)) {
				results.push({ id, success: false, reply: "Provided ID is not a valid number!" });
				continue;
			}

			const subResult = await callback(context, id);
			results.push({ id, ...subResult });
		}

		if (results.length === 1) {
			return {
				success: results[0].success,
				reply: results[0].reply
			};
		}

		const [success, fail] = core.Utils.splitByCondition(results, i => (i.success !== false));
		const successString = (success.length > 0)
			? `Success: ${invocation}ting IDs ${success.map(i => i.id).join(", ")}.`
			: "";
		const failString = (fail.length > 0)
			? `Fail: ${invocation}ting IDs ${fail.map(i => i.id).join(", ")}.`
			: "";

		return {
			reply: [successString, failString].filter(Boolean).join(" ")
		};
	}),
	Dynamic_Description: (prefix) => {
		const list = subcommands.map(i => {
			const names = [i.name, ...i.aliases].join(", ");
			const types = [(i.set) ? "set" : "", (i.unset) ? "unset" : ""].filter(Boolean).join("/");
			return `<li><code>${names}</code> (${types}) ${i.description}</li>`;
		}).join("");

		return [
			"Sets a variable that you can then use in other commands.",
			"",

			`<code>${prefix}set (variable) (data)</code>`,
			"Sets the variable of your choice",
			"",

			`<code>${prefix}unset (variable) (data)</code>`,
			"Unsets the variable of your choice",
			"",

			"List of variables:",
			`<ul>${list}</ul>`
		];
	}
});
