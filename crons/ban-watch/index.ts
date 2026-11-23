import type { SupiDate } from "supi-core";
import { defineCron } from "../../classes/cron.ts";
import { getBanStatusBatch } from "../../utils/twitch-gql.ts";

/**
 * Prueft die per "notify ban" beobachteten Accounts auf Twitch-Sperren, aus sb-v2 (alle 10 s, ganze Liste im Batch).
 * Einmal je Channel melden, dauerhaft vermerkt (Notified) - sonst kam dieselbe Sperre nach jedem Neustart erneut
 * (sodzaga, 29.07.2026). Wieder entsperrt -> Vermerk weg, die naechste Sperre wird erneut gemeldet.
 */
const BATCH_SIZE = 50;

// sb-v2 hatte hier "Account deaktiviert" - Chat-Antworten sind englisch
export const REASON_TEXT: Record<string, string> = {
	DEACTIVATED: "Account deactivated",
	TOS_INDEFINITE: "Terms of Service",
	TOS_TEMPORARY: "Terms of Service",
	TOS: "Terms of Service",
	TERMS_OF_SERVICE: "Terms of Service",
	SUSPENDED: "Suspended",
	DMCA: "DMCA"
};

type Row = { Channel: number; Login: string; Message: string | null; Notified: SupiDate | null; };

export default defineCron({
	name: "ban-watch",
	expression: "*/10 * * * * *",
	description: "Checks the accounts watched via \"notify ban\" for Twitch bans.",
	code: async function banWatch () {
		const rows = await core.Query.getRecordset<Row[]>(rs => rs
			.select("Channel", "Login", "Message", "Notified")
			.from("selfbot2_data", "Notify_Ban")
		);
		if (rows.length === 0) {
			return;
		}

		const logins = [...new Set(rows.map(i => i.Login.toLowerCase()))];
		const status = new Map<string, { banned: boolean; banReason: string | null; }>();
		for (let i = 0; i < logins.length; i += BATCH_SIZE) {
			try {
				for (const [login, info] of await getBanStatusBatch(logins.slice(i, i + BATCH_SIZE))) {
					status.set(login, info);
				}
			}
			catch (e) {
				console.warn("[ban-watch] GQL-Batch fehlgeschlagen", e);
				return; // kein Teilergebnis auswerten
			}
		}

		for (const row of rows) {
			const info = status.get(row.Login.toLowerCase());
			const channel = sb.Channel.get(row.Channel);
			if (!info || !channel) {
				continue;
			}

			const where = `Channel = ${row.Channel} AND Login = '${core.Query.escapeString(row.Login)}'`;
			if (!info.banned) {
				if (row.Notified) {
					await core.Query.raw(`UPDATE selfbot2_data.Notify_Ban SET Notified = NULL WHERE ${where}`);
				}
				continue;
			}
			if (row.Notified || channel.Mode === "Inactive") {
				continue;
			}

			// UNKNOWN = Login loest nicht auf (auch Umbenennung/Loeschung) - roh nennen statt als Ban-Grund deuten
			const raw = String(info.banReason ?? "UNKNOWN").toUpperCase();
			const reason = REASON_TEXT[raw] ?? info.banReason ?? "unknown";
			await core.Query.raw(`UPDATE selfbot2_data.Notify_Ban SET Notified = NOW(3) WHERE ${where}`);
			await sb.modules.notifications.announceBan(channel, row.Login, reason, row.Message).catch((e: unknown) => console.warn("[ban-watch]", e));
		}
	}
});
