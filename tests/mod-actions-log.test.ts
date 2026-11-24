import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseModAction } from "../chat-modules/mod-actions-log/index.ts";

const payload = (data: Record<string, unknown>) => ({ type: "moderation_action", data });

describe("mod-actions-log: parseModAction", () => {
	it("Timeout: Ziel, Dauer und Grund aus args (echte Nachricht aus dem Live-Test)", () => {
		const parsed = parseModAction(payload({
			moderation_action: "timeout", created_by: "alexmoderat", target_user_id: "1544298262",
			args: ["testaccountalex2", "10", "Triggered banphrase: test phrase (Automated by alexmoderat)"]
		}));
		assert.equal(parsed?.targetUser, "testaccountalex2");
		assert.equal(parsed?.modName, "alexmoderat");
		assert.deepEqual(parsed?.record, { type: "timeout", status: "TIMEOUT", reason: "Triggered banphrase: test phrase (Automated by alexmoderat)", duration: 10 });
	});

	it("Ban: Grund steht in args[1], keine Dauer; leerer Grund bleibt leer", () => {
		const parsed = parseModAction(payload({ moderation_action: "ban", created_by: "alexmoderat", target_user_login: "xqc", args: ["xqc", ""] }));
		assert.deepEqual(parsed?.record, { type: "ban", status: "REGULAR", reason: "", duration: null });
		assert.equal(parsed?.targetUser, "xqc");
	});

	it("unban und andere Aktionen werden nicht protokolliert", () => {
		const unban = parseModAction(payload({ moderation_action: "unban", created_by: "mod", args: ["xqc"] }));
		assert.equal(unban?.record, null);
		assert.equal(unban?.detail, "");
		assert.equal(parseModAction(payload({ moderation_action: "slow", created_by: "mod", args: ["30"] }))?.detail, "(30s)");
	});

	it("unbekannte Aktion: nur Log, kein Eintrag", () => {
		const parsed = parseModAction(payload({ moderation_action: "neuesfeature", created_by: "mod", args: [] }));
		assert.equal(parsed?.detail, null);
		assert.equal(parsed?.record, null);
	});

	it("keine Aktion in der Nachricht (z. B. channel_terms_action)", () => {
		assert.equal(parseModAction({ type: "channel_terms_action", data: { type: "delete_blocked_term" } }), null);
		assert.equal(parseModAction(null), null);
	});

	it("Ziel ohne args faellt auf target_user_login zurueck", () => {
		assert.equal(parseModAction(payload({ moderation_action: "ban", created_by: "m", target_user_login: "abc" }))?.targetUser, "abc");
	});
});
