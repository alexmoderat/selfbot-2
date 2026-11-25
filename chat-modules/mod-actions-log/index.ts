import { defineChatModule } from "../../classes/chat-module.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { blockBannedUser, unblockUnbannedUser } from "../../singletons/ban-block.ts";
import { banBlockDecision } from "../../utils/ban-block.ts";

/**
 * Protokolliert Moderationsaktionen aus chat_moderator_actions (PubSub, Web-Token) und schreibt Bans, Timeouts und
 * Warns in den Ban-Log - auch die, die Mods von Hand setzen. Aktionen, die der Bot selbst ausgeloest hat, stehen schon
 * im Log (sb.modules.moderation.actions.wasRecentlyRecorded) und werden nicht doppelt geschrieben.
 */
type ActionArgs = (string | number | null | undefined)[];
type ActionSpec = { record?: "ban" | "timeout" | "warn"; status?: string; text: (args: ActionArgs) => string; };

const ACTIONS: Record<string, ActionSpec> = {
	ban: { record: "ban", status: "REGULAR", text: a => (a[1]) ? `(${a[1]})` : "" },
	timeout: { record: "timeout", status: "TIMEOUT", text: a => `(${a[1] ?? "?"}s${(a[2]) ? `: ${a[2]}` : ""})` },
	warn: { record: "warn", status: "WARN", text: a => (a[1]) ? `(${a[1]})` : "" },
	unban: { text: () => "" },
	untimeout: { text: () => "" },
	delete: { text: a => (a[1]) ? `— "${a[1]}"` : "" },
	mod: { text: () => "" },
	unmod: { text: () => "" },
	vip: { text: () => "" },
	unvip: { text: () => "" },
	raid: { text: a => `→ ${a[0] ?? "?"}` },
	unraid: { text: () => "" },
	clear: { text: () => "" },
	emoteonly: { text: () => "" },
	emoteonlyoff: { text: () => "" },
	subscribers: { text: () => "" },
	subscribersoff: { text: () => "" },
	slow: { text: a => `(${a[0] ?? "?"}s)` },
	slowoff: { text: () => "" }
};

export type ModActionPayload = {
	data?: {
		moderation_action?: string;
		args?: ActionArgs | null;
		target_user_login?: string;
		target_user_id?: string;
		created_by?: string;
	};
};

export type ParsedModAction = {
	action: string;
	targetUser: string;
	targetUserId: string | null;
	modName: string;
	/** Text fuer das Konsolenlog; null bei unbekannter Aktion */
	detail: string | null;
	/** Nur echte Sanktionen werden in den Ban-Log geschrieben */
	record: { type: "ban" | "timeout" | "warn"; status: string; reason: string; duration: number | null; } | null;
};

/** Rohdaten aus dem Topic -> was protokolliert wird (rein, getestet). null = keine Aktion in der Nachricht */
export const parseModAction = (payload: unknown): ParsedModAction | null => {
	const data = (payload as ModActionPayload | null)?.data;
	const action = data?.moderation_action;
	if (!data || !action) {
		return null;
	}

	const args = data.args ?? [];
	const base = {
		action,
		targetUser: String(args[0] || data.target_user_login || "?"),
		targetUserId: data.target_user_id || null,
		modName: data.created_by || "?"
	};

	const spec = ACTIONS[action] as ActionSpec | undefined;
	if (!spec) {
		return { ...base, detail: null, record: null };
	}

	// timeout: args = [Ziel, Sekunden, Grund]; ban/warn: args = [Ziel, Grund]
	const isTimeout = (action === "timeout");
	return {
		...base,
		detail: spec.text(args),
		record: (spec.record) ? {
			type: spec.record,
			status: spec.status ?? "",
			reason: String((isTimeout) ? args[2] ?? "" : args[1] ?? ""),
			duration: (isTimeout) ? (Number(args[1]) || null) : null
		} : null
	};
};

export default defineChatModule({
	name: "mod-actions-log",
	description: "Logs moderation actions and records bans, timeouts and warnings in the ban log.",
	scope: "global",
	handlers: {
		modAction: (context) => {
			const parsed = parseModAction(context.payload);
			if (!parsed) {
				return;
			}

			const channelName = context.channel?.Name ?? context.broadcasterId;
			if (parsed.detail === null) {
				console.log(`[pubsub] ${parsed.action} in ${channelName} by ${parsed.modName}`);
				return;
			}

			console.log(`[pubsub] ${parsed.action}: ${parsed.targetUser} in ${channelName} by ${parsed.modName}${(parsed.detail) ? ` ${parsed.detail}` : ""}`);

			const { actions } = sb.modules.moderation;
			const botTriggered = actions.wasBotBan(parsed.targetUser, channelName);
			const selfName = (context.platform as TwitchPlatform).selfName;
			const reason = parsed.record?.reason ?? "";
			const decision = banBlockDecision({ action: parsed.action, targetUser: parsed.targetUser, modName: parsed.modName, reason, channelName, botTriggered }, selfName);
			if (decision) {
				const task = (decision === "block")
					? blockBannedUser(parsed.targetUser, parsed.targetUserId, reason, selfName)
					: unblockUnbannedUser(parsed.targetUser);
				void task.catch((e: unknown) => console.warn(`[ban-block] ${decision} fuer ${parsed.targetUser} fehlgeschlagen`, e));
			}

			if (!parsed.record || actions.wasRecentlyRecorded(parsed.targetUser, channelName)) {
				return;
			}

			actions.recordModAction({
				type: parsed.record.type,
				username: parsed.targetUser,
				userId: parsed.targetUserId,
				channelName,
				channel: context.channel,
				reason: parsed.record.reason,
				status: parsed.record.status,
				duration: parsed.record.duration,
				modName: parsed.modName
			});
		}
	}
});
