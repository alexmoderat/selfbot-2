import { defineChatModule } from "../../classes/chat-module.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { banUser } from "../../singletons/moderation.ts";

/**
 * Wertet Meldungen zum Zustand eines Channels aus, aus sb-v2 (dort IRC-NOTICEs). Ohne IRC kommen sie hier als
 * "channelState": msg_channel_suspended aus einem widerrufenen EventSub-Abo (user_removed), die anderen als
 * Drop-Grund beim Senden ueber Helix.
 *   msg_channel_suspended   Account gesperrt/geloescht -> Channel still verlassen (ban-check holt ihn zurueck)
 *   msg_channel_restricted  Feature-Sperre (FLC) -> drinbleiben, nur melden
 *   msg_suspended_channel   dito
 *   msg_banned              Bot selbst gebannt -> Channel-Owner im eigenen Channel bannen
 * Ein gesperrter Channel, in dem der Bot schon ist, meldet sich nicht zwingend - das uebernimmt der Cron ban-check.
 */
const flcChannels = new Map<number, { type: string; detectedAt: string; }>();
const selfBannedChannels = new Map<number, number>();

export const getFlcChannels = () => flcChannels;

export default defineChatModule({
	name: "channel-suspension",
	description: "Handles channel state notices (suspension, feature restriction, bot banned).",
	scope: "global",
	handlers: {
		channelState: async (context) => {
			const { channel, msgId, text } = context;
			const platform = context.platform as TwitchPlatform;

			if (msgId === "msg_channel_suspended") {
				if (await sb.modules.channelSuspension.suspendChannel(channel, "suspended")) {
					console.warn(`[channel-suspension] #${channel.Name} hat einen Twitch-Ban (${text})`);
				}
				return;
			}
			else if (msgId === "msg_channel_restricted" || msgId === "msg_suspended_channel") {
				console.warn(`[channel-suspension] #${channel.Name} ist feature-restricted (${msgId})`);
				flcChannels.set(channel.ID, { type: msgId, detectedAt: new Date().toISOString() });
				await platform.sendToBroadcaster(`⚠️ FLC-Restriction in ${channel.Name}: ${msgId}`, platform.selfId).catch(() => {});
				return;
			}
			else if (msgId !== "msg_banned") {
				console.log(`[channel-suspension] #${channel.Name}: ${msgId} - "${text}"`);
				return;
			}

			// Bot selbst gebannt -> Channel-Owner im eigenen Channel bannen (einmal je Laufzeit)
			if (!selfBannedChannels.has(channel.ID) && channel.Specific_ID) {
				console.warn(`[channel-suspension] Bot ist in #${channel.Name} gebannt`);
				const ok = await banUser({
					channelName: platform.selfName.toLowerCase(),
					broadcasterId: platform.selfId,
					userId: channel.Specific_ID,
					userName: channel.Name
				}, { reason: "Bot was banned from their channel", status: "SELF_BANNED" });

				console.warn(`[channel-suspension] Auto-Ban ${channel.Name} in #${platform.selfName}: ${(ok) ? "ok" : "fehlgeschlagen"}`);
			}

			selfBannedChannels.set(channel.ID, Date.now());
		}
	}
});
