import { defineChatModule } from "../../classes/chat-module.ts";
import { rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Fuehrt Trigger-Commands aus, aus sb-v2: Reihenfolge Muster, Whitelist, mod_only, online/offline, Cooldown;
 * es feuert nur der erste Treffer. Platzhalter {user}, {channel}, {message} ({message} spiegelt den getippten Text,
 * z. B. fuer ein "!play"-Echo - Holger_Gilruth, 13.08.2026).
 * Der Bot laeuft auf alexmoderats Account, deshalb keine Pauschal-Sperre fuer dessen Nachrichten - nur die gerade
 * gesendete eigene Trigger-Antwort wird kurz ignoriert, damit ein Echo-Trigger sich nicht selbst ausloest
 * (alexmoderat, 13.10.2026).
 */
const SELF_ECHO_WINDOW = 3000;
const recentlySent = new Map<string, number>();

export const formatTriggerResponse = (response: string, userName: string, channelName: string, message: string) => response
	.replaceAll(/\{user\}/gi, `@${userName}`)
	.replaceAll(/\{channel\}/gi, channelName)
	.replaceAll(/\{message\}/gi, message);

export default defineChatModule({
	name: "trigger-commands",
	description: "Replies to configured patterns in chat.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, messageId, data, platform } = context;
			const echoKey = `${channel.ID}::${message}`;
			const sentAt = recentlySent.get(echoKey);
			if (sentAt && Date.now() - sentAt < SELF_ECHO_WINDOW) {
				return;
			}
			else if (!channel.writable) {
				return;
			}

			const rows = await sb.modules.triggerCommands.getForChannel(channel);
			for (const row of rows) {
				let regex: RegExp;
				try {
					regex = new RegExp(row.Pattern, "i");
				}
				catch {
					continue; // defektes Muster ueberspringen
				}

				if (!regex.test(message)) {
					continue;
				}

				const whitelist = sb.modules.triggerCommands.parseWhitelist(row.Whitelist);
				if (whitelist.length > 0 && !whitelist.includes(user.Twitch_ID ?? "")) {
					continue;
				}

				const roles = rolesFromBadges(user.Name, data.badges);
				if (row.Mod_Only && !(roles.isMod || roles.isBroadcaster)) {
					continue;
				}

				if (row.Online_Only || row.Offline_Only) {
					const live = await channel.isLive();
					if ((row.Online_Only && live === false) || (row.Offline_Only && live === true)) {
						continue;
					}
				}

				// global: ein Cooldown fuer alle - sonst feuert ein Trigger, den viele kurz nacheinander ausloesen, in Serie
				const cooldownKey = (row.Global_Cooldown) ? "*" : (user.Twitch_ID ?? user.Name);
				if (sb.modules.triggerCommands.onCooldown(channel.ID, row.ID, cooldownKey, row.Cooldown)) {
					continue;
				}

				console.log(`[trigger-commands] Treffer "${row.Pattern}" von ${user.Name} in #${channel.Name}`);
				const response = formatTriggerResponse(row.Response, user.Name, channel.Name, message);
				await platform.send(response, channel, { replyTo: (row.Reply) ? messageId : null }).catch(() => {});

				recentlySent.set(`${channel.ID}::${response}`, Date.now());
				if (recentlySent.size > 500) {
					recentlySent.clear();
				}
				break;
			}
		}
	}
});
