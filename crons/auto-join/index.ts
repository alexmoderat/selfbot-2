import { defineCron } from "../../classes/cron.ts";
import { findMissing, joinByLogin, syncModeratorModes } from "../../singletons/channel-manager.ts";

/**
 * Betritt fehlende Mod-Channels, aus sb-v2s crons/auto-join: es gibt kein EventSub-Event "ich wurde irgendwo Mod",
 * also alle 2 Minuten Helix "moderated channels" abfragen (alexmoderat, 29.09.2026: sofort statt nach 20 min).
 * Danach den Mode der aktiven Channels an den Mod-Status anpassen (gemoddet -> Moderator, entmoddet -> Write).
 */
const MAX_PER_CYCLE = 25; // Rate-Limit schonen
const HEARTBEAT_MS = 30 * 60_000;
let lastHeartbeat = 0;

export default defineCron({
	name: "auto-join",
	expression: "0 */2 * * * *",
	description: "Joins missing channels (new mod channels) and keeps the channel mode in sync with the mod status.",
	code: async function autoJoin () {
		const missing = await findMissing();
		if (!missing) {
			console.warn("[auto-join] Mod-Liste von Twitch nicht erhalten");
		}
		else if (missing.length === 0 && Date.now() - lastHeartbeat > HEARTBEAT_MS) {
			// Lebenszeichen, damit ein stiller Cron im Log von einem kaputten zu unterscheiden ist
			lastHeartbeat = Date.now();
			console.log("[auto-join] laeuft, keine fehlenden Mod-Channels");
		}

		if (missing && missing.length > 0) {
			const batch = missing.slice(0, MAX_PER_CYCLE);
			console.log(`[auto-join] ${missing.length} fehlend, ${batch.length} in diesem Durchlauf`);
			for (const item of batch) {
				await joinByLogin(item.login).catch((e: unknown) => console.warn(`[auto-join] #${item.login}`, e));
			}
		}

		await syncModeratorModes().catch((e: unknown) => console.warn("[auto-join] Mod-Abgleich fehlgeschlagen", e));
	}
});
