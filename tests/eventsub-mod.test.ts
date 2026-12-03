// Mod-Themen ueber EventSub: Uebersetzung in das PubSub-Format der Module
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseModAction } from "../chat-modules/mod-actions-log/index.ts";
import { toPubSub } from "../utils/eventsub-mod.ts";

const base = { broadcaster_user_id: "20", moderator_user_login: "modx" };
type Payload = { type?: string; data: Record<string, any>; };
const payload = (type: string, event: object, sentAt?: number) => toPubSub("10", type, { ...base, ...event }, sentAt)?.payload as Payload;

describe("EventSub-Mod-Themen", () => {
	it("baut das Topic mit Bot- und Broadcaster-ID", () => {
		assert.equal(toPubSub("10", "channel.moderate", { ...base, action: "clear" })?.topic, "chat_moderator_actions.10.20");
	});

	it("uebersetzt Timeout samt Dauer und Grund", () => {
		const parsed = parseModAction(payload("channel.moderate", { action: "timeout", timeout: { user_id: "5", user_login: "spammer", reason: "spam", expires_at: "2026-01-01T00:10:00Z" } }, Date.parse("2026-01-01T00:00:00Z")));
		assert.deepEqual(parsed?.record, { type: "timeout", status: "TIMEOUT", reason: "spam", duration: 600 });
		assert.equal(parsed?.targetUser, "spammer");
		assert.equal(parsed?.targetUserId, "5");
		assert.equal(parsed?.modName, "modx");
	});

	it("uebersetzt Ban und laesst Shared-Chat-Aktionen weg", () => {
		const parsed = parseModAction(payload("channel.moderate", { action: "ban", ban: { user_id: "5", user_login: "spammer", reason: "bot" } }));
		assert.equal(parsed?.record?.type, "ban");
		assert.equal(parsed?.record?.reason, "bot");
		assert.equal(toPubSub("10", "channel.moderate", { ...base, action: "shared_chat_ban" }), null);
	});

	it("AutoMod: zurueckgehalten ist PENDING, Badges unbekannt", () => {
		const held = payload("automod.message.hold", { user_id: "5", user_login: "a", message_id: "m1", message: { text: "hi" } });
		assert.equal(held.type, "automod_caught_message");
		assert.equal(held.data.status, "PENDING");
		assert.equal(held.data.message.id, "m1");
		assert.equal(held.data.message.sender.badges, null);
		assert.equal(payload("automod.message.update", { status: "Approved" }).data.status, "ALLOWED");
	});

	it("Low-Trust: Werte gross wie bei PubSub", () => {
		const data = payload("channel.suspicious_user.message", { user_id: "5", user_login: "a", low_trust_status: "restricted", ban_evasion_evaluation: "likely", message: { message_id: "m1", text: "hi" } }).data;
		assert.equal(data.low_trust_user.treatment, "RESTRICTED");
		assert.equal(data.low_trust_user.ban_evasion_evaluation, "LIKELY_EVADER");
		assert.equal(data.message_id, "m1");
		assert.equal(payload("channel.suspicious_user.update", { low_trust_status: "none" }).data.treatment, "NO_TREATMENT");
	});

	it("Shield Mode an und aus", () => {
		assert.equal(payload("channel.shield_mode.begin", {}).data.is_shield_mode_active, true);
		assert.equal(payload("channel.shield_mode.end", {}).data.shield_mode_last_deactivated_by.login, "modx");
	});
});
