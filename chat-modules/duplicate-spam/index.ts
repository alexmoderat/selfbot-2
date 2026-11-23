import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Koordinierte Spam-Angriffe, aus sb-v2: mehrere frische Accounts posten binnen kurzer Zeit denselben Text als
 * ihre erste Nachricht. Zahlenfolgen werden vor dem Vergleich zu "#" (alexmoderat, 22.09.2026, Bot-Raid in
 * #zockerinjulia: gleiches Symbol-Template, nur die Ziffern wechselten). Eingehender Raid -> 30 s Pause.
 */
const WINDOW = 10_000;
const USER_THRESHOLD = 4;
const MIN_TEXT_LENGTH = 6;
const PUBLIC_REASON = "Coordinated spam attack detected";

export type Entry = { userName: string; userId: string; ts: number; };
const recent = new Map<number, Map<string, Entry[]>>();

/**
 * Eine Erstnachricht merken. Gibt die beteiligten Eintraege zurueck, sobald USER_THRESHOLD verschiedene User denselben
 * (normalisierten) Text im Zeitfenster geschrieben haben, sonst null. Rein, damit sie ohne Chat testbar ist.
 */
export const trackFirstMessage = (channelMap: Map<string, Entry[]>, norm: string, entry: Entry, now: number): Entry[] | null => {
	const entries = (channelMap.get(norm) ?? []).filter(i => now - i.ts < WINDOW && i.userId !== entry.userId);
	entries.push(entry);
	channelMap.set(norm, entries);
	if (entries.length < USER_THRESHOLD) {
		return null;
	}

	channelMap.delete(norm); // verhindert doppeltes Ausloesen im gleichen Fenster
	return entries;
};

export const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ").replace(/\d+/g, "#");

export default defineChatModule({
	name: "duplicate-spam",
	description: `Bans everyone involved when ${USER_THRESHOLD}+ different users post the same first message within ${WINDOW / 1000}s.`,
	scope: "global",
	handlers: {
		usernotice: (context) => {
			if (context.msgId === "raid") {
				sb.modules.moderation.raid.suppressChannel(context.channel.ID);
			}
		},
		message: async (context) => {
			const { channel, user, message, data, platform } = context;
			const userId = user.Twitch_ID;
			if (!userId || userId === platform.selfId || channel.Mode !== "Moderator" || sb.modules.moderation.raid.isSuppressed(channel.ID)) {
				return;
			}

			const norm = normalize(message);
			const roles = rolesFromBadges(user.Name, data.badges);
			if (norm.length < MIN_TEXT_LENGTH || roles.isMod || roles.isBroadcaster || !data.isFirstMessage) {
				return;
			}

			const now = Date.now();
			let channelMap = recent.get(channel.ID);
			if (!channelMap) {
				channelMap = new Map();
				recent.set(channel.ID, channelMap);
			}

			const entries = trackFirstMessage(channelMap, norm, { userName: user.Name, userId, ts: now }, now);
			if (!entries) {
				return;
			}

			console.warn(`[duplicate-spam] Spam-Muster in #${channel.Name}: "${message}" von ${entries.length} Usern`);

			const reason = formatAutoBanReason(PUBLIC_REASON, platform.selfName);
			for (const entry of entries) {
				await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, entry.userId, entry.userName), {
					reason,
					publicReason: PUBLIC_REASON,
					status: "SPAM_PATTERN"
				}).catch(() => false);
			}
		}
	}
});
