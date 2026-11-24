import { defineChatModule } from "../../classes/chat-module.ts";
import type { TwitchPlatform } from "../../platforms/twitch.ts";
import { getSuspension, reactivateChannel, suspendChannel } from "../../singletons/channel-suspension.ts";
import { setModerator } from "../../singletons/channel-manager.ts";

/**
 * Wertet Meldungen zum Zustand eines Channels aus, aus sb-v2 (dort IRC-NOTICEs). Ohne IRC kommen sie hier als
 * "channelState": msg_channel_suspended aus einem widerrufenen EventSub-Abo (user_removed), die anderen als
 * Drop-Grund beim Senden ueber Helix.
 *   msg_channel_suspended   Account gesperrt/geloescht -> Channel still verlassen (ban-check holt ihn zurueck)
 *   msg_channel_restricted  Feature-Sperre (FLC) -> drinbleiben, nur melden
 *   msg_suspended_channel   dito
 *   msg_banned              Bot selbst gebannt -> Channel inaktiv setzen wie DontAddThisBot, kein Auto-Ban des Owners mehr
 *                           (alexmoderat, 08.11.2026). Grund "bot_banned" holt ban-check nicht automatisch zurueck - zurueck
 *                           nur per Unban-Event (chatrooms-user-v1) oder von Hand (join).
 * Dazu wie DontAddThisBot (pubSubHandler, user_moderation_action) die Bans des eigenen Kontos aus PubSub chatrooms-user-v1:
 * ban -> inaktiv (bot_banned), unban -> wieder aktiv mit dem vorherigen Mode. Eigenes Unmod -> sofort Mode Write.
 * Ein gesperrter Channel, in dem der Bot schon ist, meldet sich nicht zwingend - das uebernimmt der Cron ban-check.
 */
const flcChannels = new Map<number, { type: string; detectedAt: string; }>();
const BOT_BANNED: ReadonlySet<string> = new Set(["bot_banned"]);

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
				if (await suspendChannel(channel, "suspended")) {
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
			else if (msgId === "msg_banned") {
				if (await suspendChannel(channel, "bot_banned")) {
					console.warn(`[channel-suspension] Bot ist in #${channel.Name} gebannt, Channel inaktiv`);
				}
				return;
			}

			console.log(`[channel-suspension] #${channel.Name}: ${msgId} - "${text}"`);
		},
		modAction: async (context) => {
			const data = (context.payload as { data?: { moderation_action?: string; args?: string[]; target_user_login?: string; }; } | undefined)?.data;
			const target = String(data?.args?.[0] ?? data?.target_user_login ?? "").toLowerCase();
			const platform = context.platform as TwitchPlatform;
			if (data?.moderation_action === "unmod" && context.channel && target === platform.selfName.toLowerCase()) {
				await setModerator(context.channel, false);
			}
		},
		chatroomsUser: async (context) => {
			const { type, data } = (context.payload ?? {}) as { type?: string; data?: { channel_id?: string; action?: string; }; };
			if (type !== "user_moderation_action" || !data?.channel_id) {
				return;
			}

			const platform = context.platform as TwitchPlatform;
			const channel = sb.Channel.getBySpecificId(String(data.channel_id), platform);
			console.warn(`[channel-suspension] ${new Date().toISOString()} Eigenes Konto: ${data.action} in #${channel?.Name ?? data.channel_id}`);
			if (!channel) {
				return;
			}

			if (data.action === "ban") {
				await suspendChannel(channel, "bot_banned");
			}
			else if (data.action === "unban") {
				// Der Ban hat Mod- und VIP-Status genommen (Twitch) -> als normaler User zurueck, ohne Mod-Topics
				const suspension = await getSuspension(channel);
				if (suspension?.reason === "bot_banned" && (suspension.previousMode === "Moderator" || suspension.previousMode === "VIP")) {
					await channel.setDataProperty("inactive", { ...suspension, previousMode: "Write" });
				}

				if (await reactivateChannel(channel, platform, BOT_BANNED)) {
					console.log(`[channel-suspension] #${channel.Name}: Bot entbannt, wieder aktiv`);
				}
			}
		}
	}
});
