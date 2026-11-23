import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Bannt bei einem ploetzlichen Schub Erstnachrichten, unabhaengig vom Text, aus sb-v2 (alexmoderat, 22.09.2026,
 * Bot-Raid in #zockerinjulia mit mehreren Templates parallel, jedes unter der duplicate-spam-Schwelle).
 * Hoeheres Fehlalarm-Risiko (echter Hype sieht gleich aus), deshalb:
 *  - Twitch-Raid setzt aus (gemeinsam mit duplicate-spam)
 *  - nur je Channel eingeschaltet (Channel_Data raidProtection), Default aus
 *  - permanenter Ban war alexmoderats ausdruecklicher Wunsch
 *  - Probelauf (raidProtectionDryRun, Default an): meldet nur im Modlog, wen es gebannt HAETTE
 */
const WINDOW = 5_000;
const USER_THRESHOLD = 8;
const PUBLIC_REASON = "Coordinated raid attack detected";

export type RaidEntry = { userId: string; userName: string; ts: number; };
const recent = new Map<number, RaidEntry[]>();

/**
 * Erstnachricht eines Users im Channel merken. Gibt die beteiligten Eintraege zurueck, sobald USER_THRESHOLD verschiedene
 * User im Zeitfenster geschrieben haben (der Speicher wird dann geleert), sonst null. Rein, damit sie ohne Chat testbar ist.
 */
export const trackRaidMessage = (store: Map<number, RaidEntry[]>, channelId: number, entry: RaidEntry): RaidEntry[] | null => {
	const entries = (store.get(channelId) ?? []).filter(i => entry.ts - i.ts < WINDOW);
	if (!entries.some(i => i.userId === entry.userId)) {
		entries.push(entry);
	}
	store.set(channelId, entries);
	if (entries.length < USER_THRESHOLD) {
		return null;
	}

	store.set(channelId, []); // verhindert doppeltes Ausloesen im gleichen Fenster
	return entries;
};

export default defineChatModule({
	name: "raid-protection",
	description: `Bans on ${USER_THRESHOLD}+ different first messages within ${WINDOW / 1000}s, regardless of text - only where enabled.`,
	scope: "global",
	handlers: {
		usernotice: (context) => {
			if (context.msgId === "raid") {
				sb.modules.moderation.raid.suppressChannel(context.channel.ID);
			}
		},
		message: async (context) => {
			const { channel, user, data, platform } = context;
			const userId = user.Twitch_ID;
			if (!userId || userId === platform.selfId || channel.Mode !== "Moderator" || sb.modules.moderation.raid.isSuppressed(channel.ID)) {
				return;
			}

			const roles = rolesFromBadges(user.Name, data.badges);
			if (roles.isMod || roles.isBroadcaster || isTrustedSender(roles) || !data.isFirstMessage) {
				return;
			}
			else if ((await channel.getDataProperty("raidProtection")) !== true) {
				return;
			}

			const entries = trackRaidMessage(recent, channel.ID, { userId, userName: user.Name, ts: Date.now() });
			if (!entries) {
				return;
			}

			const names = entries.map(i => i.userName);

			// Im Zweifel Probelauf, nicht scharf
			if ((await channel.getDataProperty("raidProtectionDryRun")) !== false) {
				console.warn(`[raid-protection] PROBELAUF in #${channel.Name}: haette ${entries.length} gebannt - ${names.join(", ")}`);
				await sb.modules.moderation.actions.sayModLog(`🧪 DRY RUN — would have banned ${entries.length} in #${channel.Name}: ${names.map(i => `@${i}`).join(" ")}`);
				return;
			}

			console.warn(`[raid-protection] Raid-Angriff in #${channel.Name}: ${entries.length} Erstnachrichten binnen ${WINDOW / 1000} s`);
			const reason = formatAutoBanReason(PUBLIC_REASON, platform.selfName);
			for (const entry of entries) {
				await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, entry.userId, entry.userName), {
					reason,
					publicReason: PUBLIC_REASON,
					status: "RAID_ATTACK",
					automated: true
				}).catch(() => false);
			}
		}
	}
});
