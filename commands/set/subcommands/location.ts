import { fetchGeoLocationData, toUserLocation } from "../../../utils/command-utils.ts";
import type { ArgumentsSubcommand } from "./types.ts";

export default {
	name: "location",
	aliases: [],
	parameter: "arguments",
	description: `Sets/unsets your IRL location. If you add the keyword "private", it's going to be hidden. This location is used in commands such as weather, time, and others.`,
	flags: {
		pipe: false
	},
	set: async (context, ...args) => {
		let hidden = false;
		let visibilityType = "public";

		const first = args.at(0);
		const last = args.at(-1);
		const resultArgs = [...args];

		if (first === "public" || last === "public") {
			hidden = false;
			visibilityType = "public";
			if (first === "public") {
				resultArgs.shift();
			}
			else {
				resultArgs.pop();
			}
		}
		else if (first === "private" || last === "private") {
			hidden = true;
			visibilityType = "private";
			if (first === "private") {
				resultArgs.shift();
			}
			else {
				resultArgs.pop();
			}
		}

		if (resultArgs.length === 0) {
			const location = await context.user.getDataProperty("location");
			if (location) {
				if (location.hidden === hidden) {
					return {
						success: false,
						reply: `Your location is already ${visibilityType}!`
					};
				}
				else {
					await context.user.setDataProperty("location", { ...location, hidden });
					return {
						success: true,
						reply: `Your location has been set to ${visibilityType}.`
					};
				}
			}
			else {
				return {
					success: false,
					reply: "No location provided!",
					cooldown: 2500
				};
			}
		}

		// Supibot schickt hier versehentlich auch "private"/"public" mit in die Suche - resultArgs ist gemeint
		const query = resultArgs.join(" ");
		const result = await fetchGeoLocationData(query);
		if (!result.success) {
			return {
				success: false,
				reply: "No location found for given query!"
			};
		}

		await context.user.setDataProperty("location", toUserLocation(result, hidden));

		return {
			success: true,
			reply: `Successfully set your ${visibilityType} location.`
		};
	},
	unset: async (context) => {
		const location = await context.user.getDataProperty("location");
		if (!location) {
			return {
				success: false,
				reply: `You don't have a location set up, so there is nothing to unset!`
			};
		}

		await context.user.setDataProperty("location", null);
		return {
			success: true,
			reply: "Your location has been unset successfully."
		};
	}
} satisfies ArgumentsSubcommand;
