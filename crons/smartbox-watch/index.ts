import { defineCron } from "../../classes/cron.ts";
import { sendAlert } from "../../singletons/moderation.ts";
import { gqlSmartbox } from "../../utils/twitch-gql.ts";

/**
 * Meldet per Discord, sobald der SmartBox-GQL-Zugang nicht mehr geht, aus sb-v2 (alexmoderat, 02.10.2026: "Bin gespannt
 * wann Twitch das dicht macht"). Probe: user.relationship eines beliebigen Paars - mit gueltigem Token ein Objekt,
 * bei Sperre/ungueltigem Token null oder ein HTTP-Fehler. Ohne SMARTBOX_GQL_* still aus.
 */
const TWITCH_USER_ID = "12826";
export const FAILURES_BEFORE_ALERT = 2;
export const REPEAT = 24 * 60 * 60 * 1000;

export type HealthState = { failures: number; alerting: boolean; lastAlertAt: number; };
export type HealthAction = "alert" | "repeat" | "recover" | null;

export const newHealthState = (): HealthState => ({ failures: 0, alerting: false, lastAlertAt: 0 });

/** Erst nach 2 Fehlschlaegen in Folge melden (transiente GQL-Fehler), hoechstens taeglich erinnern, einmal entwarnen */
export const evaluate = (state: HealthState, healthy: boolean, now: number): HealthAction => {
	if (healthy) {
		const wasAlerting = state.alerting;
		state.failures = 0;
		state.alerting = false;
		state.lastAlertAt = 0;
		return (wasAlerting) ? "recover" : null;
	}

	state.failures++;
	if (state.failures < FAILURES_BEFORE_ALERT) {
		return null;
	}
	else if (!state.alerting) {
		state.alerting = true;
		state.lastAlertAt = now;
		return "alert";
	}
	else if (now - state.lastAlertAt >= REPEAT) {
		state.lastAlertAt = now;
		return "repeat";
	}

	return null;
};

const state = newHealthState();

export default defineCron({
	name: "smartbox-watch",
	expression: "0 */30 * * * *",
	description: "Checks SmartBox GQL access and reports outages via Discord.",
	code: async function smartboxWatch () {
		if (!process.env.SMARTBOX_GQL_CLIENT_ID || !process.env.SMARTBOX_GQL_TOKEN) {
			return;
		}

		const selfName = sb.Platform.getAsserted("twitch").selfName;
		let ok = false;
		let why = "";
		try {
			const data = await gqlSmartbox<{ user: { relationship: unknown; } | null; }>(`query {
				user(login: ${JSON.stringify(selfName)} lookupType: ALL) {
					relationship(targetUserID: "${TWITCH_USER_ID}") { followedAt }
				}
			}`);
			ok = Boolean(data?.user?.relationship);
			why = (ok) ? "" : "Antwort ohne relationship (Integrity-Sperre oder Token ungueltig)";
		}
		catch (e) {
			why = `HTTP-Fehler: ${(e as Error).message}`;
		}

		const action = evaluate(state, ok, Date.now());
		if (action === "recover") {
			await sendAlert("✅ **SmartBox-GQL wieder erreichbar** — subage, chatters (Nicht-Mod-Channels) und der Editor-Weg von settitle/setgame laufen wieder.");
		}
		else if (action) {
			await sendAlert(`🔴 **SmartBox-GQL ausgefallen** (${why})\n`
				+ "Betroffen: subage, chatters in Nicht-Mod-Channels, Editor-Weg von settitle/setgame.\n"
				+ "Token neu aus Moltorino holen und in .env unter SMARTBOX_GQL_TOKEN eintragen; falls Twitch die Client-Id gesperrt hat, Alternative suchen."
				+ ((action === "repeat") ? "\n(Erinnerung: weiterhin ausgefallen)" : ""));
		}
	}
});
