import { declare } from "../../classes/command.ts";
import { fetchModeratedChannels } from "../../platforms/twitch-utils.ts";
import { uploadToHaste } from "../../utils/haste.ts";
import { fetchUserRoleList } from "../../utils/roles-tv.ts";
import { getModSinceMany, sortBySince } from "../../utils/mod-since.ts";

/**
 * In wie vielen Channels ein User Mod ist, aus sb-v2: fuer den Bot selbst ueber Helix moderation/channels, fuer alle
 * anderen ueber roles.tv (ohne Autorisierung - alexmoderat, 29.09.2026: "wir brauchen doch dafuer kein token").
 * sb-v2 las fuer den Bot den moderated_channels_cache des Auto-Join-Crons; den gibt es hier nicht, also live.
 * Jeder Channel bekommt "since" (Datum der Mod-Vergabe, ninou2, 06.11.2026), aelteste zuerst; bei sehr vielen
 * Channels nur die ersten DATED_MAX, damit ein Aufruf nicht tausende GQL-Abfragen ausloest.
 */
const DATED_MAX = 300;

const withSince = async <T extends { login: string; }>(rows: readonly T[], mod: string) => {
	if (rows.length > DATED_MAX) {
		return { rows: rows.map(i => ({ ...i, since: null as string | null })), dated: false };
	}

	const since = await getModSinceMany(rows.map(i => i.login), mod);
	const dated = rows.map(i => ({ ...i, since: since.get(i.login)?.slice(0, 10) ?? null }));
	return { rows: sortBySince(dated), dated: true };
};

export default declare({
	Name: "modcount",
	Aliases: ["ml"],
	Cooldown: 3000,
	Description: "In how many channels a user is a moderator.",
	Usage: "modcount [user]",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function modCount (context, targetRaw) {
		const display = context.displayName;
		const target = (targetRaw ?? context.user.Name).toLowerCase().replace("@", "");
		const twitch = sb.Platform.getAsserted("twitch");
		const self = twitch.selfName;

		if (target === self) {
			const channels = await fetchModeratedChannels(twitch.selfId);
			if (!channels) {
				return { reply: `@${display}, couldn't get the moderated channels from Twitch right now.` };
			}

			const { rows: json } = await withSince(channels.map(i => ({ broadcasterId: i.id, login: i.login, name: i.login })), self);
			const url = await uploadToHaste(JSON.stringify({ user: self, count: json.length, channels: json }, null, 2));
			return { reply: `@${display}, ${self} mods in ${json.length} channels: ${url}` };
		}

		const tv = await fetchUserRoleList(target, "moderators").catch(() => null);
		if (!tv) {
			return { reply: `@${display}, couldn't get mod data for ${target} (roles.tv unavailable or unknown user).` };
		}

		// total ist roles.tvs Zahl; die Liste kann ein paar Eintraege kuerzer sein (sb-v2: 204 gegen 202)
		const { rows: json, dated } = await withSince(tv.entries.map(i => ({ login: i.login, name: i.displayName ?? i.login })), target);
		const url = await uploadToHaste(JSON.stringify({ user: target, source: "roles.tv", count: tv.total, listed: json.length, ...((dated) ? {} : { note: `no dates above ${DATED_MAX} channels` }), channels: json }, null, 2));
		return { reply: `@${display}, ${target} mods in ${tv.total} channels (via roles.tv): ${url}` };
	},
	Dynamic_Description: null
});
