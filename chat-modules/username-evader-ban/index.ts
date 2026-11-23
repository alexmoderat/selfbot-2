import type { Channel } from "../../classes/channel.ts";
import { defineChatModule } from "../../classes/chat-module.ts";
import type { Platform } from "../../platforms/template.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { USERNAME_EVADER_PATTERNS, findEvaderPattern } from "../../utils/username-evader.ts";

/**
 * Bannt User, deren Username ein bekanntes Ban-Evader-Muster enthaelt (utils/username-evader.ts), aus sb-v2.
 *   lowTrust  - PubSub, feuert zuverlaessig bei der ersten Nachricht eines Twitch-markierten Users
 * Der Weg ueber userJoin (Join-Poller) entfaellt im Neubau.
 */
type LowTrustPayload = {
	type?: string;
	data?: {
		target_user?: string;
		target_user_id?: string;
		low_trust_user?: { id?: string; login?: string; user_id?: string; user_login?: string; sender?: { user_id?: string; login?: string; }; };
	};
};

// login#channel - keine Doppel-Banversuche innerhalb einer Laufzeit
const banned = new Set<string>();

const handle = async (platform: Platform, channel: Channel, login: string, userId: string | null) => {
	const key = `${login}#${channel.Name}`;
	if (banned.has(key)) {
		return;
	}
	banned.add(key);
	if (banned.size > 10_000) {
		banned.clear();
	}

	const pattern = findEvaderPattern(channel.Name, login);
	if (!pattern) {
		return;
	}

	console.warn(`[username-evader-ban] "${login}" matcht /${pattern.source}/ in #${channel.Name}`);
	const id = userId ?? (await fetchTwitchUser(login).catch(() => null))?.id ?? null;
	if (!id) {
		console.warn(`[username-evader-ban] User-ID fuer ${login} nicht gefunden`);
		return;
	}

	const label = `Ban Evader - Username pattern: ${pattern.source}`;
	await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, id, login), {
		reason: formatAutoBanReason(label, platform.selfName),
		publicReason: label,
		status: "USERNAME_EVADER"
	});
};

export default defineChatModule({
	name: "username-evader-ban",
	description: "Bans ban evaders by username pattern on their first low-trust event.",
	scope: "global",
	handlers: {
		lowTrust: async (context) => {
			const { channel } = context;
			if (!channel || !USERNAME_EVADER_PATTERNS[channel.Name] || channel.Mode !== "Moderator") {
				return;
			}

			const payload = context.payload as LowTrustPayload | null;
			const data = payload?.data;
			if (!data || payload.type !== "low_trust_user_new_message") {
				return;
			}

			const ltu = data.low_trust_user ?? {};
			const login = ltu.sender?.login ?? data.target_user ?? ltu.login ?? ltu.user_login;
			const userId = ltu.sender?.user_id ?? data.target_user_id ?? ltu.id ?? ltu.user_id ?? null;
			if (login) {
				await handle(context.platform, channel, login.toLowerCase(), userId);
			}
		}
	}
});
