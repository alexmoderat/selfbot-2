import { setTimeout as sleep } from "node:timers/promises";
import { declare } from "../../classes/command.ts";
import { fetchModeratedChannels, fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";

const BAN_DELAY = 650; // gleiches Tempo wie massban, der Ratelimit-Bucket ist token-gebunden

/**
 * Bannt einen User in allen moderierten Channels, die per !crossbanoptin zugestimmt haben (aus sb-v2).
 * alexmoderat, 11.09.2026: "Ich will ihn ja nicht in allen meinen moderated channels bannen nur in opted in channels".
 */
export default declare({
	Name: "crossban",
	Aliases: ["cb"],
	Cooldown: 3000,
	Description: "Bans one user across every channel this bot moderates.",
	Usage: "crossban <username|user_id> [reason]",
	Flags: ["owner"],
	Params: [],
	Whitelist_Response: null,
	Code: async function crossban (context, target, ...reasonWords) {
		const display = context.displayName;

		// Erst als Login aufloesen, nicht per /^\d+$/ raten - Twitch erlaubt rein numerische Logins (Vorfall 11.09.2026)
		const login = (target ?? "").replace("@", "").toLowerCase();
		const user = await fetchTwitchUser(login);
		const userId = user?.id ?? ((/^\d+$/.test(login)) ? login : null);
		if (!userId) {
			return { reply: `@${display}, user "${target}" not found.` };
		}

		// "Cross-ban" immer im Grund, sonst erkennt ein Mod im Modlog nicht, woher der Ban kommt (21.09.2026)
		const customReason = reasonWords.join(" ").trim();
		const reason = formatAutoBanReason((customReason) ? `Cross-ban: ${customReason}` : "Cross-ban", context.platform.selfName);

		const moderated = await fetchModeratedChannels(context.platform.selfId);
		if (moderated === null) {
			return { reply: `@${display}, could not fetch the moderated channel list right now.` };
		}

		// Der eigene Channel taucht nicht in "moderated" auf (Broadcaster ist kein Mod seiner selbst, Vorfall 11.09.2026)
		const home = context.platform.selfName;
		const candidates = [...new Set([...moderated.map(i => i.login), home])];
		const channels = [];
		for (const name of candidates) {
			const channel = sb.Channel.get(name, sb.Platform.get("twitch"));
			if (channel && await channel.getDataProperty("crossbanOptIn") === true) {
				channels.push(name);
			}
		}

		if (channels.length === 0) {
			return { reply: `@${display}, no channels opted in — a channel's mods need to run crossbanoptin on first.` };
		}

		await context.sendIntermediateMessage(`@${display}, banning ${target} (${userId}) in ${channels.length} channel(s) — this'll take about ${Math.ceil(channels.length * BAN_DELAY / 60_000)} min.`);

		let banned = 0;
		let failed = 0;
		for (const channelName of channels) {
			const banTarget = await sb.modules.moderation.actions.resolveTarget(channelName, userId, user?.login ?? login);
			const ok = (banTarget) ? await sb.modules.moderation.actions.banUser(banTarget, { reason, status: "CROSSBAN" }) : false;
			if (ok) {
				banned++;
			}
			else {
				failed++;
			}

			await sleep(BAN_DELAY);
		}

		return { reply: `@${display}, crossban done — banned ${target} in ${banned}/${channels.length} channel(s)${(failed) ? `, ${failed} failed` : ""}.` };
	},
	Dynamic_Description: null
});
