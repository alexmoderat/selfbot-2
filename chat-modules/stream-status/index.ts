import { defineChatModule } from "../../classes/chat-module.ts";

/**
 * Stream-Start/-Ende, Raids, Shield-Mode und Titel-/Kategoriewechsel protokollieren, aus sb-v2. Haelt den Stream-Zustand
 * (Start, Spiel, Kategoriewechsel) fuer Stream-Statistiken (Block 6) und Benachrichtigungen (Block 8) - die
 * Live-/Titel-Ansagen selbst kommen mit Block 8. Start/Ende ueber EventSub stream.online/offline.
 */
type BroadcastSettings = { old_status?: string; status?: string; old_game?: string; game?: string; };

const fetchCurrentGame = async (broadcasterId: string) => {
	const response = await core.Got.get("Helix")<{ data: { game_name?: string; }[]; }>({
		url: "channels",
		searchParams: { broadcaster_id: broadcasterId }
	}).catch(() => null);

	return response?.body.data?.[0]?.game_name || null;
};

export default defineChatModule({
	name: "stream-status",
	description: "Logs stream start/end, raids, shield mode and title/category changes, and keeps the stream state.",
	scope: "global",
	handlers: {
		online: async (context) => {
			const { channel } = context;
			console.log(`[stream-status] Stream up: #${channel.Name}`);
			const game = (channel.Specific_ID) ? await fetchCurrentGame(channel.Specific_ID) : null;
			await sb.modules.channelStats.setStreamState(channel, game).catch((e: unknown) => console.warn("[stream-status]", e));
		},
		offline: async (context) => {
			console.log(`[stream-status] Stream down: #${context.channel.Name}`);
			await sb.modules.channelStats.clearStreamState(context.channel).catch((e: unknown) => console.warn("[stream-status]", e));
		},
		raid: (context) => {
			const payload = context.payload as { type?: string; raid?: { target_login?: string; viewer_count?: number; }; } | null;
			if (!context.channel || !payload?.raid) {
				return;
			}
			else if (payload.type === "raid_go_v2") {
				console.log(`[stream-status] Raid: #${context.channel.Name} -> ${payload.raid.target_login ?? "?"} (${payload.raid.viewer_count ?? "?"} Viewer)`);
			}
			else if (payload.type === "raid_cancel_v2") {
				console.log(`[stream-status] Raid abgebrochen: #${context.channel.Name} -> ${payload.raid.target_login ?? "?"}`);
			}
		},
		shieldMode: (context) => {
			type ShieldData = { data?: { is_shield_mode_active?: boolean; shield_mode_last_activated_by?: { login?: string; }; shield_mode_last_deactivated_by?: { login?: string; }; }; };
			const data = (context.payload as ShieldData | null)?.data;
			if (!context.channel || !data) {
				return;
			}

			const active = Boolean(data.is_shield_mode_active);
			const by = (active) ? data.shield_mode_last_activated_by?.login : data.shield_mode_last_deactivated_by?.login;
			console.log(`[stream-status] Shield Mode ${(active) ? "AN" : "AUS"} in #${context.channel.Name} (by ${by ?? "?"})`);
		},
		broadcastSettings: async (context) => {
			const channel = context.channel;
			const payload = context.payload as BroadcastSettings | null;
			if (!channel || !payload) {
				return;
			}

			const changes = [];
			if (payload.old_status !== payload.status) {
				changes.push(`Titel: "${payload.old_status ?? ""}" -> "${payload.status ?? ""}"`);
			}
			if (payload.old_game !== payload.game) {
				changes.push(`Kategorie: "${payload.old_game ?? ""}" -> "${payload.game ?? ""}"`);
			}
			if (changes.length > 0) {
				console.log(`[stream-status] #${channel.Name} hat Stream-Infos geaendert: ${changes.join(" | ")}`);
			}

			if (payload.old_game !== payload.game && await sb.modules.channelStats.getStreamState(channel).catch(() => null)) {
				await sb.modules.channelStats.addStreamGameChange(channel, payload.game ?? null).catch(() => {});
			}
		}
	}
});
