import { setTimeout as sleep } from "node:timers/promises";
import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import { Filter } from "../../classes/filter.ts";
import { fetchChatters } from "../../utils/twitch-lists.ts";

/**
 * Pingt alle aktuell im Chat Anwesenden, optional mit Ankuendigung, aus sb-v2 (alexmoderat, 22.09.2026). Bewusst nur
 * die eigene Chatterliste (keine frei eingebbaren Namen) und hoechstens 100 Pings; braucht Mod-Rechte des Bots.
 * Sperrliste fuer missbrauchende Mods ("Kannst ja ne Funktion adden das ich user blacklisten kann"): sb-v2 fuehrte eine
 * eigene Tabelle, hier ist es Supibots Filter - eine globale Blacklist fuer User + massping (wie "ban user:x
 * command:massping channel:global"). block/unblock/blocklist nur fuer Bot-Administratoren.
 */
const MAX_PINGS = 100;
const PINGS_PER_MESSAGE = 15;
const SEND_DELAY = 400;
const COMMAND_NAME = "massping";

const findBlock = (userId: number) => Filter.getLocals("Blacklist", { command: COMMAND_NAME, includeInactive: true, skipUserCheck: true })
	.find(i => i.User_Alias === userId && i.Channel === null && i.Platform === null && i.Invocation === null) ?? null;

/** Wer per "optout massping" (oder "optout all") raus ist, wird nicht mitgepingt (ItsBr0dyy, 04.11.2026: "how do i opt out") */
export const withoutOptedOut = async (names: readonly string[], options: Pick<Parameters<typeof Filter.getLocals>[1], "channel" | "platform" | "invocation">) => {
	const filters = Filter.getLocals("Opt-out", { ...options, command: COMMAND_NAME, skipUserCheck: true });
	const users = await Promise.all(filters.map(i => sb.User.get(i.User_Alias as number)));
	const optedOut = new Set(users.map(i => i?.Name.toLowerCase()));
	return names.filter(i => !optedOut.has(i.toLowerCase()));
};

export default declare({
	Name: "massping",
	Aliases: ["pingall"],
	Cooldown: 3000,
	Description: `Pings everyone currently in chat (max ${MAX_PINGS}), optionally with an announcement text. Owner: "massping block/unblock/blocklist <user>" locks a mod out globally.`,
	Usage: "massping [announcement text] | massping block <user> [reason] | massping unblock <user> | massping blocklist",
	Flags: ["mod", "cooldown-notice", "opt-out"],
	Params: [],
	Whitelist_Response: null,
	Code: async function massping (context, first, ...words) {
		const display = context.displayName;
		const sub = first?.toLowerCase();

		if (sub === "block" || sub === "unblock" || sub === "blocklist") {
			if ((await context.user.getDataProperty("administrator")) !== true) {
				return { reply: `@${display}, bot owner only.` };
			}

			if (sub === "blocklist") {
				const blocked = Filter.getLocals("Blacklist", { command: COMMAND_NAME, skipUserCheck: true })
					.filter(i => i.User_Alias !== null && i.Channel === null);
				const names = await Promise.all(blocked.map(async i => (await sb.User.get(i.User_Alias as number))?.Name ?? `#${i.User_Alias}`));
				return { reply: (names.length > 0) ? `@${display}, blocked from ${COMMAND_NAME} (${names.length}): ${await listOrLink(names, `Blocked from ${COMMAND_NAME}`)}` : `@${display}, no one is blocked from ${COMMAND_NAME}.` };
			}

			const target = words[0]?.toLowerCase().replace(/^[@#]+/, "").trim();
			if (!target) {
				return { reply: `@${display}, Usage: ${context.usedPrefix}${context.invocation} ${sub} <user>${(sub === "block") ? " [reason]" : ""}` };
			}

			const user = await sb.User.get(target);
			const existing = (user) ? findBlock(user.ID) : null;
			if (sub === "unblock") {
				if (!existing?.Active) {
					return { reply: `@${display}, ${target} wasn't blocked.` };
				}

				await existing.toggle();
				return { reply: `@${display}, ${target} can use ${COMMAND_NAME} again.` };
			}

			if (!user) {
				return { reply: `@${display}, user ${target} not found.` };
			}
			else if (existing) {
				if (!existing.Active) {
					await existing.toggle();
				}
			}
			else {
				const reason = words.slice(1).join(" ").trim();
				await Filter.create({
					User_Alias: user.ID,
					Command: COMMAND_NAME,
					Type: "Blacklist",
					Response: "Reason",
					Reason: `You've been blocked from using ${COMMAND_NAME}.${(reason) ? ` (${reason})` : ""}`,
					Issued_By: context.user.ID
				});
			}

			return { reply: `@${display}, ${target} can no longer use ${COMMAND_NAME} (any channel).` };
		}

		const channel = context.channel;
		if (!channel?.Specific_ID) {
			return { reply: `@${display}, this only works in a channel.` };
		}

		const result = await fetchChatters(channel.Specific_ID, context.platform.selfId);
		if (result.forbidden) {
			return { reply: `@${display}, no mod rights in #${channel.Name} — Twitch only gives out the chatter list to moderators.` };
		}

		const names = await withoutOptedOut(
			result.names.filter(i => i.toLowerCase() !== context.platform.selfName),
			{ channel, platform: context.platform, invocation: context.invocation }
		);
		if (names.length === 0) {
			return { reply: `@${display}, no one else is in chat right now.` };
		}

		const pinged = names.slice(0, MAX_PINGS);
		const chunks: string[] = [];
		for (let i = 0; i < pinged.length; i += PINGS_PER_MESSAGE) {
			chunks.push(pinged.slice(i, i + PINGS_PER_MESSAGE).map(j => `@${j}`).join(" "));
		}

		const announcement = [first, ...words].filter(Boolean).join(" ").trim();
		if (announcement) {
			chunks[0] = `${announcement} ${chunks[0]}`;
		}

		for (let i = 0; i < chunks.length; i++) {
			if (i > 0) {
				await sleep(SEND_DELAY);
			}

			await context.sendIntermediateMessage(chunks[i]);
		}

		console.log(`[massping] #${channel.Name} von ${context.user.Name}: ${pinged.length} gepingt${(names.length > MAX_PINGS) ? ` (gedeckelt, ${names.length} da)` : ""}`);
		return { reply: null };
	},
	Dynamic_Description: null
});
