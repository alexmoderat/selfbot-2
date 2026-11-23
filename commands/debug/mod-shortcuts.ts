import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import type { LowTrustTreatment } from "../../singletons/moderation.ts";

// Moderations-Kuerzel fuer den eval (alexmoderat, 05.11.2026: "dieser bot hat ueberall kuerzer" - dort
// sb.svc.twitch.gql.manageChatRestriction({ channelID, targetID, treatment })). Hier mit Logins statt IDs:
// "=js return mod.restrict('kattah', 'forsen')". Bans/Timeouts laufen ueber sb.modules.moderation.actions.banUser() (Ban-Log, autoban-Schalter).

const TREATMENTS: Record<string, LowTrustTreatment> = {
	restricted: "restricted",
	restrict: "restricted",
	r: "restricted",
	activemonitoring: "active_monitoring",
	monitor: "active_monitoring",
	monitored: "active_monitoring",
	m: "active_monitoring",
	none: "no_treatment",
	notreatment: "no_treatment",
	off: "no_treatment",
	unrestrict: "no_treatment"
};

/** "restricted", "monitor", "none", "ACTIVE_MONITORING" ... -> Helix-Wert, sonst null */
export const parseTreatment = (input: string): LowTrustTreatment | null => TREATMENTS[input.toLowerCase().replace(/[\s_-]/g, "")] ?? null;

const normalizeLogin = (login: string) => login.trim().replace(/^[@#]+/, "").toLowerCase();

const target = async (channel: string, user: string) => {
	const found = await fetchTwitchUser(normalizeLogin(user));
	if (!found) {
		throw new Error(`unknown user "${user}"`);
	}

	const result = await sb.modules.moderation.actions.resolveTarget(normalizeLogin(channel), found.id, found.login);
	if (!result) {
		throw new Error(`unknown channel "${channel}"`);
	}

	return result;
};

const failure = (response: { statusCode: number; body: unknown; }) => {
	const message = (response.body as { message?: string; } | null)?.message;
	return `failed [${response.statusCode}]${(message) ? `: ${message}` : ""}`;
};

export const modShortcuts = {
	/** treatment: restricted (Standard), monitor, none */
	restrict: async (channel: string, user: string, treatment = "restricted") => {
		const value = parseTreatment(treatment);
		if (!value) {
			throw new Error(`unknown treatment "${treatment}" (restricted, monitor, none)`);
		}

		const t = await target(channel, user);
		const response = await sb.modules.moderation.actions.restrictUser(t, value);
		return (response.ok) ? `${t.userName} → ${value} in #${t.channelName}` : failure(response);
	},
	ban: async (channel: string, user: string, reason = "") => {
		const t = await target(channel, user);
		const ok = await sb.modules.moderation.actions.banUser(t, { reason, status: "MANUAL" });
		return (ok) ? `${t.userName} banned in #${t.channelName}` : "failed (see pm2 logs)";
	},
	timeout: async (channel: string, user: string, seconds = 600, reason = "") => {
		const t = await target(channel, user);
		const ok = await sb.modules.moderation.actions.banUser(t, { reason, duration: seconds, status: "MANUAL" });
		return (ok) ? `${t.userName} timed out for ${seconds}s in #${t.channelName}` : "failed (see pm2 logs)";
	},
	unban: async (channel: string, user: string) => {
		const t = await target(channel, user);
		const response = await sb.modules.moderation.actions.unbanUser(t);
		return (response.ok) ? `${t.userName} unbanned in #${t.channelName}` : failure(response);
	}
};

/** Twitch-ID zu einem Login, null wenn es ihn nicht gibt */
export const idOf = async (login: string) => (await fetchTwitchUser(normalizeLogin(login)))?.id ?? null;
