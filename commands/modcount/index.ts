import { declare } from "../../classes/command.ts";
import { fetchModeratedChannels } from "../../platforms/twitch-utils.ts";
import { uploadList } from "../../utils/haste.ts";
import { fetchModStats, formatModStats, type ModStats } from "../../utils/mod-stats.ts";
import { fetchUserModStats, fetchUserRoleList } from "../../utils/roles-tv.ts";
import { getChannelsWithRole, getEditableChannels, type RoleChannels } from "../../utils/twitch-gql.ts";

/**
 * In wie vielen Channels ein User Mod ist, aus sb-v2: fuer den Bot selbst ueber Helix moderation/channels, fuer alle
 * anderen ueber roles.tv (ohne Autorisierung - alexmoderat, 29.09.2026: "wir brauchen doch dafuer kein token").
 * sb-v2 las fuer den Bot den moderated_channels_cache des Auto-Join-Crons; den gibt es hier nicht, also live.
 * Link-Inhalt: einfache Namensliste, alphabetisch (alexmoderat, 11.11.2026: das "since" je Channel - ninou2, 06.11.2026 -
 * "interessiert niemanden"; kostete pro Aufruf hunderte GQL-Abfragen und war fuer den Paste-Server zu gross).
 */
const statsSuffix = (stats: ModStats | null) => (stats) ? ` (${formatModStats(stats)})` : "";

const sortedLogins = (logins: readonly string[]) => [...new Set(logins)].sort((a, b) => a.localeCompare(b));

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

			const logins = sortedLogins(channels.map(i => i.login));
			const url = await uploadList(`${self} — moderated channels`, logins);
			// Lead-Mod- und Editor-Kanaele (alexmoderat, 16.11.2026: "mach den leadmod cmd, kannst an ml dranhaengen",
			// "kriegt man auch die editor Anzahl"); nur wenn der Web-Token zum Bot-Account gehoert
			const [stats, lead, editor] = await Promise.all([
				fetchModStats(channels.map(i => i.id)).catch(() => null),
				getChannelsWithRole("lead_mod").catch(() => null),
				getEditableChannels().catch(() => null)
			]);

			const parts = [];
			const roles: [string, RoleChannels | null][] = [["Lead Mod", lead], ["Editor", editor]];
			for (const [label, info] of roles) {
				if (info && info.userId === String(twitch.selfId)) {
					const listUrl = (info.logins.length > 0)
						? await uploadList(`${self} — ${label.toLowerCase()} channels`, sortedLogins(info.logins))
						: null;
					parts.push(`${label} in ${info.logins.length}${(info.hasNextPage) ? "+" : ""}${(listUrl) ? `: ${listUrl}` : ""}`);
				}
			}

			const extra = (parts.length > 0) ? ` | ${parts.join(" | ")}` : "";
			return { reply: `@${display}, ${self} mods in ${logins.length} channels${statsSuffix(stats)}: ${url}${extra}` };
		}

		const [tv, tvStats] = await Promise.all([
			fetchUserRoleList(target, "moderators").catch(() => null),
			fetchUserModStats(target).catch(() => null)
		]);
		if (!tv) {
			// StreamDatabase gibt die Liste nur eingeloggten Nutzern per API heraus, also auf die Seite verlinken
			return { reply: `https://streamdatabase.com/twitch/moderated-channels/${encodeURIComponent(target)}` };
		}

		// total ist roles.tvs Zahl; die Liste kann ein paar Eintraege kuerzer sein (sb-v2: 204 gegen 202)
		const url = await uploadList(`${target} — moderated channels (via roles.tv)`, sortedLogins(tv.entries.map(i => i.login)));
		return { reply: `@${display}, ${target} mods in ${tv.total} channels${statsSuffix(tvStats)} (via roles.tv): ${url}` };
	},
	Dynamic_Description: null
});
