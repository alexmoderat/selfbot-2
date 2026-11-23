import { defineChatModule } from "../../classes/chat-module.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";
import { rolesFromBadges } from "../../utils/text-analysis.ts";
import { accountAgeDays } from "../../utils/twitch-lists.ts";

/**
 * Bannt frische Accounts bei ihrer ersten Nachricht, unabhaengig von AutoMod, aus sb-v2 (nach dem Perma-Ban eines
 * Dauerstoerers am 28.07.2026 war eine Serie Wegwerfaccounts absehbar). Nur wo eingeschaltet (Channel_Data
 * newAccountGuard): die Regel trifft zwangslaeufig auch Leute, die schlicht neu bei Twitch sind.
 * Nur bei der ERSTEN Nachricht, sonst ginge pro Nachricht eine Helix-Abfrage raus.
 */
const MIN_AGE_DAYS = 7;
const PUBLIC_REASON = `Account younger than ${MIN_AGE_DAYS} days`;

export default defineChatModule({
	name: "new-account-guard",
	description: "Bans fresh accounts on their first message - only in channels that enabled it.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, data, platform } = context;
			const userId = user.Twitch_ID;
			// Erst die billigen Ausschluesse, dann die Einstellung, dann Twitch
			if (!data.isFirstMessage || !userId || userId === platform.selfId || channel.Mode !== "Moderator") {
				return;
			}

			const roles = rolesFromBadges(user.Name, data.badges);
			if (roles.isBroadcaster || roles.isMod || roles.isVip || roles.isSubscriber) {
				return;
			}
			else if ((await channel.getDataProperty("newAccountGuard")) !== true) {
				return;
			}

			const age = await accountAgeDays(userId, { byId: true });
			if (!age || age.ageDays >= MIN_AGE_DAYS) {
				return;
			}

			console.warn(`[new-account-guard] Frischer Account (${age.ageDays.toFixed(1)} d) bei erster Nachricht: ${user.Name} in #${channel.Name}`);
			await sb.modules.moderation.actions.autoBan(sb.modules.moderation.actions.targetFromChannel(channel, userId, user.Name), {
				reason: formatAutoBanReason(PUBLIC_REASON, platform.selfName),
				publicReason: PUBLIC_REASON,
				status: "AUTOMOD_NEWACCOUNT_FIRSTMSG",
				automated: true
			});
		}
	}
});
