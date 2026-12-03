/**
 * Mod-Themen ueber EventSub (rein, ohne Netzwerk): welche Abos je Channel noetig sind und wie ein Event in Topic und
 * Nutzlast des alten PubSub uebersetzt wird. So bleiben die Chat-Module unveraendert.
 */
export const MOD_SUBSCRIPTIONS = [
	{ type: "channel.moderate", version: "2" },
	{ type: "automod.message.hold", version: "2" },
	{ type: "automod.message.update", version: "2" },
	{ type: "channel.suspicious_user.message", version: "1" },
	{ type: "channel.suspicious_user.update", version: "1" },
	{ type: "channel.shield_mode.begin", version: "1" },
	{ type: "channel.shield_mode.end", version: "1" }
] as const;

/** PubSub-Topics, die EventSub ersetzt bzw. die ohne Web-Token ohnehin abgelehnt werden */
export const REPLACED_TOPIC_PREFIXES = new Set(["chat_moderator_actions", "automod-queue", "low-trust-users", "shield-mode", "channel-unban-requests"]);

type Target = { user_id?: string; user_login?: string; reason?: string | null; expires_at?: string; message_id?: string; message_body?: string; wait_time_seconds?: number; follow_duration_minutes?: number; };
type ModEvent = {
	broadcaster_user_id?: string;
	moderator_user_login?: string;
	user_id?: string;
	user_login?: string;
	action?: string;
	message_id?: string;
	message?: { message_id?: string; text?: string; };
	reason?: string;
	status?: string;
	low_trust_status?: string;
	ban_evasion_evaluation?: string;
	[key: string]: unknown;
};

const treatment = (status: string | undefined) => (!status || status === "none") ? "NO_TREATMENT" : status.toUpperCase();
const EVASION: Record<string, string> = { likely: "LIKELY_EVADER", possible: "POSSIBLE_EVADER" };

const moderationAction = (event: ModEvent, sentAt: number) => {
	const action = event.action;
	// Aktionen aus dem Shared Chat gehoeren dem anderen Channel
	if (!action || action.startsWith("shared_chat_")) {
		return null;
	}

	const target = (event[action] ?? {}) as Target;
	const login = target.user_login;
	let args: (string | number)[] = (login) ? [login] : [];
	if (action === "ban" || action === "warn") {
		args = [login ?? "", target.reason ?? ""];
	}
	else if (action === "timeout") {
		const seconds = Math.round((Date.parse(target.expires_at ?? "") - sentAt) / 1000);
		args = [login ?? "", (seconds > 0) ? seconds : "", target.reason ?? ""];
	}
	else if (action === "delete") {
		args = [login ?? "", target.message_body ?? "", target.message_id ?? ""];
	}
	else if (action === "slow") {
		args = [target.wait_time_seconds ?? ""];
	}

	return {
		type: "moderation_action",
		data: { moderation_action: action, args, target_user_login: login, target_user_id: target.user_id, created_by: event.moderator_user_login }
	};
};

export const toPubSub = (selfId: string, type: string, raw: unknown, sentAt = Date.now()): { topic: string; payload: unknown; } | null => {
	const event = raw as ModEvent | null;
	const broadcasterId = event?.broadcaster_user_id;
	if (!event || !broadcasterId) {
		return null;
	}

	const wrap = (prefix: string, payload: unknown) => ({ topic: `${prefix}.${selfId}.${broadcasterId}`, payload });
	switch (type) {
		case "channel.moderate": {
			const payload = moderationAction(event, sentAt);
			return (payload) ? wrap("chat_moderator_actions", payload) : null;
		}
		case "automod.message.hold":
		case "automod.message.update": {
			const held = (type === "automod.message.hold");
			const status = (held) ? "PENDING" : ({ approved: "ALLOWED", denied: "DENIED" }[String(event.status).toLowerCase()] ?? String(event.status).toUpperCase());
			return wrap("automod-queue", {
				type: "automod_caught_message",
				data: {
					status,
					reason_code: event.reason,
					resolver_login: (held) ? undefined : event.moderator_user_login,
					message: {
						id: event.message_id,
						content: { text: event.message?.text },
						// badges null = unbekannt: EventSub liefert sie hier nicht
						sender: { user_id: event.user_id, login: event.user_login, badges: null }
					}
				}
			});
		}
		case "channel.suspicious_user.message":
			return wrap("low-trust-users", {
				type: "low_trust_user_new_message",
				data: {
					message_id: event.message?.message_id,
					message_content: { text: event.message?.text },
					low_trust_user: {
						sender: { user_id: event.user_id, login: event.user_login },
						treatment: treatment(event.low_trust_status),
						ban_evasion_evaluation: EVASION[event.ban_evasion_evaluation ?? ""] ?? "UNKNOWN"
					}
				}
			});
		case "channel.suspicious_user.update":
			return wrap("low-trust-users", {
				type: "low_trust_user_treatment_update",
				data: {
					target_user_id: event.user_id,
					target_user: event.user_login,
					treatment: treatment(event.low_trust_status),
					updated_by: { login: event.moderator_user_login }
				}
			});
		case "channel.shield_mode.begin":
		case "channel.shield_mode.end": {
			const active = (type === "channel.shield_mode.begin");
			const by = { login: event.moderator_user_login };
			return wrap("shield-mode", {
				data: { is_shield_mode_active: active, [(active) ? "shield_mode_last_activated_by" : "shield_mode_last_deactivated_by"]: by }
			});
		}
		default:
			return null;
	}
};
