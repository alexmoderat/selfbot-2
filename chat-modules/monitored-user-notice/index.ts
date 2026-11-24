import { defineChatModule } from "../../classes/chat-module.ts";
import { autoBan, getModLogChannel, sayModLog, targetFromChannel } from "../../singletons/moderation.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { getMonitoredStatus } from "../../utils/catquery-api.ts";
import { createBanLimiter, monitoredBanLabel, shouldBanMonitored } from "../../utils/monitored-ban.ts";
import { createNotifier } from "../../utils/monitored-notice.ts";
import { isTrustedSender, rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Erstnachricht eines bei CatQuery ueberwachten Accounts, aus sb-v2:
 *  - Ban, wenn der Grund dafuer taugt (nicht "Self-Promo", ausser in alexmoderat/alex_sbottats, siehe monitored-ban.ts)
 *  - sonst (oder wenn der Ban nicht ausgefuehrt wird, z. B. "autoban all disable") ein Hinweis im Mod-Log
 * Nur Erstnachrichten nicht vertrauenswuerdiger Sender, damit die Anfragen an CatQuery wenige bleiben.
 * Hoechstens 10 Bans pro Minute. Ban ausschalten: MONITORED_BAN=0 (Hinweise bleiben).
 */
const notifier = createNotifier({ lookup: getMonitoredStatus, say: sayModLog });
const limiter = createBanLimiter(10, 60_000);

export default defineChatModule({
	name: "monitored-user-notice",
	description: "Bans accounts monitored by CatQuery on their first message (self-promo only in own channels), otherwise a mod-log notice.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, data, platform } = context;
			const userId = user.Twitch_ID;
			if (!data.isFirstMessage || !userId || userId === platform.selfId || channel.Name === getModLogChannel()) {
				return;
			}
			else if (isTrustedSender(rolesFromBadges(user.Name, data.badges))) {
				return;
			}

			const status = await notifier.lookup(user.Name);
			if (!status?.monitored) {
				return;
			}

			const canBan = process.env.MONITORED_BAN !== "0" && channel.Mode === "Moderator";
			if (canBan && shouldBanMonitored(status, channel.Name) && limiter.tryTake()) {
				const label = monitoredBanLabel(status.reason);
				const ok = await autoBan(targetFromChannel(channel, userId, user.Name), {
					reason: formatAutoBanReason(label, platform.selfName),
					publicReason: label,
					status: "CATQUERY_MONITORED",
					automated: true
				});

				if (ok) {
					console.warn(`[monitored-user-notice] Ban ${user.Name} in #${channel.Name} - CatQuery: ${status.reason ?? "?"}`);
					return;
				}
			}

			await notifier.notify(user.Name, status, channel.Name, message);
		}
	}
});
