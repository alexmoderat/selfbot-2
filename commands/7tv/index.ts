import { SupiDate } from "supi-core";
import { declare, type Context, type Permissions, type StrictResult } from "../../classes/command.ts";
import {
	addEmote,
	checkSevenTvAvailable,
	fetchSevenTvChannelData,
	fetchSevenTvToken,
	findOldestIndex,
	getActiveEmoteSetId,
	getEmoteInSet,
	getEmoteData,
	getEmotesInSet,
	getGlobalEmotes,
	getSevenTvChannelData,
	searchEmotesInSet,
	removeEmote,
	SEVEN_TV_DEFAULT_LIMIT,
	sevenTvEmoteIdRegex,
	syncLocalDataToApi
} from "../../utils/seventv.ts";

/**
 * Supibots 7tv: rotierende Liste von 7TV-Emotes, ueber dem Limit faellt das aelteste wieder raus (ninou2, 26.10.2026:
 * "can ur bot add emotes using 7tv link"; alexmoderat: Supibots Variante). Abweichungen:
 *  - ohne "reward" (Kanalpunkte-Bindung) - alexmoderat: "Über channelpoint will ich eigentlich nicht"
 *  - Supibots Ambassadors -> Channel-Mods (dazu Broadcaster und Bot-Administratoren)
 *  - Supibots Whitelist (Freischaltung je Channel) -> eingerichtet ist der Channel, sobald ein Mod den Command einmal
 *    benutzt; vorher antwortet er anderen nur mit "not set up"
 */
const MAX_EMOTE_LIMIT = 250;
const EDITOR_HINT = "Check if I am set up as the 7TV editor for this channel";

const canManage = (permissions: Permissions) => permissions.administrator || permissions.channelOwner || permissions.moderator;

/**
 * Wer !add/!remove benutzen darf: Mods (Standard) oder nur der Streamer (ninou2, 29.10.2026: "is there a way to make it
 * streamer only options"). Umschalten per "7tv access streamer|mods", nur durch den Streamer selbst.
 */
export const canUseDirect = (permissions: Permissions, streamerOnly: boolean) => (
	permissions.administrator || permissions.channelOwner || (!streamerOnly && permissions.moderator)
);
const directDenied = async (context: Context) => {
	const streamerOnly = Boolean(await context.channel?.getDataProperty("sevenTvStreamerOnly"));
	return (canUseDirect(await context.getUserPermissions(), streamerOnly))
		? null
		: (streamerOnly) ? "only the streamer can do that in this channel." : "only mods and the streamer can do that.";
};

const access = async (context: Context, mode: string | undefined): Promise<StrictResult> => {
	const channel = context.channel;
	if (!channel) {
		return { success: false, reply: "This command cannot be used in PMs!" };
	}

	const current = Boolean(await channel.getDataProperty("sevenTvStreamerOnly"));
	const describe = (streamerOnly: boolean) => (streamerOnly) ? "streamer only" : "mods and the streamer";
	const value = mode?.toLowerCase();
	if (!value) {
		return { success: true, reply: `!add and !remove can be used by: ${describe(current)}.` };
	}

	const permissions = await context.getUserPermissions();
	if (!permissions.channelOwner && !permissions.administrator) {
		return { success: false, reply: "Only the streamer can change who can use !add and !remove." };
	}

	const streamerOnly = ["streamer", "owner", "broadcaster"].includes(value);
	if (!streamerOnly && !["mods", "mod", "moderators"].includes(value)) {
		return { success: false, reply: `Usage: ${context.usedPrefix}7tv access streamer | ${context.usedPrefix}7tv access mods` };
	}

	await channel.setDataProperty("sevenTvStreamerOnly", streamerOnly);
	return { success: true, reply: `!add and !remove can now be used by: ${describe(streamerOnly)}.` };
};

type Subcommand = {
	name: string;
	aliases: string[];
	execute: (context: Context, type: string, ...args: string[]) => Promise<StrictResult>;
};

const add: Subcommand = {
	name: "add",
	aliases: ["replace"],
	execute: async (context, type, ...args) => {
		const channel = context.channel;
		if (!channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}

		const localData = await fetchSevenTvChannelData(channel);
		let emoteIndexToReplace: number | null = null;
		if (type === "replace") {
			const [emoteName] = args.splice(0, 1);
			if (!emoteName || args.length === 0) {
				return { success: false, reply: "You didn't provide an emote to replace!" };
			}

			const emoteToReplace = localData.emotes.find(i => i.name === emoteName);
			if (!emoteToReplace) {
				return { success: false, reply: "That emote is not currently in the list!" };
			}
			else if (emoteToReplace.requester !== context.user.Name) {
				return { success: false, reply: "That emote has not been added by you!" };
			}

			emoteIndexToReplace = localData.emotes.indexOf(emoteToReplace);
		}

		const match = args.join(" ").match(sevenTvEmoteIdRegex);
		if (!match) {
			return { success: false, reply: "You didn't provide a proper emote ID! Post a 7TV website emote link if you're unsure." };
		}

		const emoteId = match[1];
		const globalCollision = (await getGlobalEmotes()).find(i => i.id === emoteId);
		if (globalCollision) {
			return { success: false, reply: `Can't add ${globalCollision.name} because it's a global emote!` };
		}

		const apiEmotes = await getEmotesInSet(localData.emoteSetId);
		if (apiEmotes.some(i => i.id === emoteId)) {
			return { success: false, reply: "Your provided emote is already added!" };
		}

		const emoteData = await getEmoteData(emoteId);
		if (!emoteData || emoteData.deleted) {
			const reason = (!emoteData) ? "doesn't exist" : "was deleted";
			return { success: false, reply: `Your provided emote ${reason}!` };
		}
		else if (apiEmotes.some(i => i.alias === emoteData.defaultName)) {
			return { success: false, reply: "Your provided emote has a name conflict with an existing emote!" };
		}

		const apiEmoteIds = new Set(apiEmotes.map(i => i.id));
		const combinedEmoteData = localData.emotes.filter(i => apiEmoteIds.has(i.id));
		const limit = localData.limit ?? SEVEN_TV_DEFAULT_LIMIT;
		const token = fetchSevenTvToken();

		let removedEmoteString = "";
		if (combinedEmoteData.length >= limit || emoteIndexToReplace !== null) {
			const index = emoteIndexToReplace ?? findOldestIndex(combinedEmoteData);
			const candidate = combinedEmoteData[index];
			const result = await removeEmote(token, candidate.id, localData.emoteSetId);
			if (!result.success) {
				return { success: false, reply: `Could not add emote! ${EDITOR_HINT} (error code ${result.statusCode})` };
			}

			const [removedEmote] = combinedEmoteData.splice(index, 1);
			removedEmoteString = ` Removed ${removedEmote.name} to make space.`;
		}

		const addResult = await addEmote(token, emoteId, localData.emoteSetId);
		if (!addResult.success) {
			return { success: false, reply: `Could not add emote! ${EDITOR_HINT} (error code ${addResult.statusCode})` };
		}

		combinedEmoteData.push({
			id: emoteId,
			added: SupiDate.now(),
			name: emoteData.defaultName,
			requester: context.user.Name
		});

		await channel.setDataProperty("sevenTvRotatingEmotes", { ...localData, emotes: combinedEmoteData });
		return { success: true, reply: `Added ${emoteData.defaultName} to the list.${removedEmoteString}` };
	}
};

const check: Subcommand = {
	name: "check",
	aliases: ["list"],
	execute: async (context, _type, emote) => {
		if (!context.channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}

		const { emotes } = await fetchSevenTvChannelData(context.channel);
		if (emotes.length === 0) {
			return { success: true, reply: "There are no rotating 7TV emotes set up in this channel right now." };
		}

		const targetEmote = (emote) ? emotes.find(i => i.name === emote) : null;
		if (targetEmote) {
			const { requester, added, name } = targetEmote;
			const who = (requester === context.user.Name) ? "you" : requester;
			return { success: true, reply: `${name} added by ${who} ${core.Utils.timeDelta(added)}.` };
		}

		const prefix = (emote) ? "Could not find your emote, so here's a list: " : "";
		const names = emotes.toSorted((a, b) => a.added - b.added).map(i => i.name).join(" ");
		return { success: true, reply: `${prefix}Current emotes (oldest to newest): ${names}` };
	}
};

const limit: Subcommand = {
	name: "limit",
	aliases: ["amount"],
	execute: async (context, _type, rawLimit) => {
		if (!context.channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}

		const localData = await fetchSevenTvChannelData(context.channel);
		if (typeof rawLimit !== "string") {
			return { success: true, reply: `Current amount: ${localData.limit ?? SEVEN_TV_DEFAULT_LIMIT} emotes.` };
		}
		else if (!canManage(await context.getUserPermissions())) {
			return { success: false, reply: "You can't change the amount! Only mods and channel owners can." };
		}

		const value = Number(rawLimit);
		if (!core.Utils.isValidInteger(value, 1) || value > MAX_EMOTE_LIMIT) {
			return { success: false, reply: `Your provided amount is not valid! It should an integer value between 1 and ${MAX_EMOTE_LIMIT} (inclusive).` };
		}

		localData.limit = value;
		await context.channel.setDataProperty("sevenTvRotatingEmotes", localData);
		return { success: true, reply: `Successfully set the amount of rotating emotes to ${value}.` };
	}
};

const remove: Subcommand = {
	name: "remove",
	aliases: [],
	execute: async (context, _type, ...args) => {
		if (!context.channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}

		const emote = args.at(0);
		if (!emote) {
			return { success: false, reply: "You must provide an emote name!" };
		}

		const localData = await fetchSevenTvChannelData(context.channel);
		const index = localData.emotes.findIndex(i => i.name === emote);
		if (index === -1) {
			return { success: false, reply: "Your provided emote is either not added or is not a part of the rotating list!" };
		}

		const emoteData = localData.emotes[index];
		if (emoteData.requester !== context.user.Name && !canManage(await context.getUserPermissions())) {
			return { success: false, reply: "You cannot remove that emote because you didn't request it!" };
		}

		const result = await removeEmote(fetchSevenTvToken(), emoteData.id, localData.emoteSetId);
		if (!result.success) {
			return { success: false, reply: `Could not remove emote! ${EDITOR_HINT} (error code ${result.statusCode})` };
		}

		localData.emotes.splice(index, 1);
		await context.channel.setDataProperty("sevenTvRotatingEmotes", localData);

		const who = (emoteData.requester === context.user.Name) ? "your" : `${emoteData.requester}'s`;
		return { success: true, reply: `Successfully removed ${who} emote ${emote} from the list.` };
	}
};

const subcommands: Subcommand[] = [add, check, limit, remove];

/**
 * "!add <Link oder ID> [Name]" - ninou2, 26.10.2026: "the command should be like !add EMOTElink CUSTOMname", ohne Namen
 * "it adds the original name from the link". Dauerhaft ins aktive Set, nicht Teil der rotierenden Liste; nur Mods.
 */
const directAdd = async (context: Context, ...args: string[]): Promise<StrictResult> => {
	const channel = context.channel;
	if (!channel) {
		return { success: false, reply: "This command cannot be used in PMs!" };
	}

	const denied = await directDenied(context);
	if (denied) {
		return { success: false, reply: denied };
	}

	const [link, alias, ...rest] = args;
	const match = link?.match(sevenTvEmoteIdRegex);
	if (!match || rest.length > 0) {
		return { success: false, reply: `Usage: ${context.usedPrefix}${context.invocation} <7TV emote link or ID> [name]` };
	}

	const emoteId = match[1];
	const setId = await getActiveEmoteSetId(channel);
	const emoteData = await getEmoteInSet(emoteId, setId);
	if (!emoteData || emoteData.deleted) {
		const reason = (!emoteData) ? "doesn't exist" : "was deleted";
		return { success: false, reply: `Your provided emote ${reason}!` };
	}
	// 7TV meldet ein doppeltes Hinzufuegen nicht als Fehler - selbst pruefen
	else if (emoteData.aliasInSet) {
		return { success: false, reply: `That emote is already added as ${emoteData.aliasInSet}!` };
	}

	const name = alias ?? emoteData.defaultName;
	if ((await searchEmotesInSet(setId, name)).some(i => i.alias === name)) {
		return { success: false, reply: `There's already an emote called ${name}! Use a different name.` };
	}

	const result = await addEmote(fetchSevenTvToken(), emoteId, setId, alias);
	if (!result.success) {
		return { success: false, reply: `Could not add emote! ${result.error ?? EDITOR_HINT} (error code ${result.statusCode})` };
	}

	return {
		success: true,
		reply: (alias && alias !== emoteData.defaultName)
			? `Added ${emoteData.defaultName} as ${alias}.`
			: `Added ${emoteData.defaultName}.`
	};
};

/**
 * "!remove <Name>" - Gegenstueck zu !add (alexmoderat, 26.10.2026): entfernt ein beliebiges Emote aus dem aktiven Set;
 * Name exakt, sonst ohne Gross-/Kleinschreibung, wenn eindeutig. Nur Mods.
 */
const directRemove = async (context: Context, ...args: string[]): Promise<StrictResult> => {
	const channel = context.channel;
	if (!channel) {
		return { success: false, reply: "This command cannot be used in PMs!" };
	}

	const denied = await directDenied(context);
	if (denied) {
		return { success: false, reply: denied };
	}

	const [name, ...rest] = args;
	if (!name || rest.length > 0) {
		return { success: false, reply: `Usage: ${context.usedPrefix}${context.invocation} <emote name>` };
	}

	const setId = await getActiveEmoteSetId(channel);
	const apiEmotes = await searchEmotesInSet(setId, name);
	const exact = apiEmotes.find(i => i.alias === name);
	const loose = apiEmotes.filter(i => i.alias.toLowerCase() === name.toLowerCase());
	const target = exact ?? ((loose.length === 1) ? loose[0] : null);
	if (!target) {
		return {
			success: false,
			reply: (loose.length > 1)
				? `There are several emotes called ${name} with different capitalization - write it exactly.`
				: `There's no 7TV emote called ${name} in this channel!`
		};
	}

	const result = await removeEmote(fetchSevenTvToken(), target.id, setId);
	if (!result.success) {
		return { success: false, reply: `Could not remove emote! ${result.error ?? EDITOR_HINT} (error code ${result.statusCode})` };
	}

	return { success: true, reply: `Removed ${target.alias}.` };
};

export default declare({
	Name: "7tv",
	Aliases: ["add", "remove"],
	Cooldown: 10000,
	Description: "Manages a rotating list of 7TV emotes, where users can add or replace a 7TV emote of their choosing within that list.",
	Usage: "add <emote link or ID> [name] | remove <emote name> | 7tv (emote link or ID) | 7tv replace <old emote> <new link> | 7tv check [emote] | 7tv limit [number] | 7tv remove <emote> | 7tv access streamer|mods (who can use add/remove)",
	Flags: ["mention"],
	Params: [],
	Whitelist_Response: null,
	Code: async function sevenTv (context, type, ...args) {
		if (context.platform.name !== "twitch") {
			return { success: false, reply: "This command is only usable on Twitch!" };
		}
		else if (!context.channel) {
			return { success: false, reply: "This command cannot be used in PMs!" };
		}
		else if (context.invocation === "add") {
			return await directAdd(context, ...[type, ...args].filter((i): i is string => typeof i === "string"));
		}
		else if (context.invocation === "remove") {
			return await directRemove(context, ...[type, ...args].filter((i): i is string => typeof i === "string"));
		}

		else if (type?.toLowerCase() === "access") {
			return await access(context, args[0]);
		}

		// Ersatz fuer Supibots Whitelist: erst nutzbar, wenn ein Mod den Channel einmal eingerichtet hat
		if (!(await getSevenTvChannelData(context.channel)) && !canManage(await context.getUserPermissions())) {
			return { success: false, reply: "7TV is not set up in this channel!" };
		}
		else if (!(await checkSevenTvAvailable(context.channel))) {
			return { success: false, reply: "7TV is not set up in this channel!" };
		}

		await syncLocalDataToApi(context.channel);

		const name = type?.toLowerCase();
		if (!name && args.length === 0) {
			return await check.execute(context, "check");
		}

		const subcommand = subcommands.find(i => i.name === name || i.aliases.includes(name ?? ""));
		if (!subcommand) {
			return await add.execute(context, "add", ...[type, ...args].filter((i): i is string => typeof i === "string"));
		}

		return await subcommand.execute(context, name as string, ...args);
	},
	Dynamic_Description: null
});
