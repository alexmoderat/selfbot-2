import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { promoVariants } from "../chat-modules/low-trust/index.ts";
import { ModerationModule } from "../singletons/moderation-module.ts";
import { _reset as resetLowTrust, applyTreatment, isBanEvader, isSuspicious, markEvader } from "../singletons/low-trust-state.ts";

describe("Low-Trust", () => {
	it("Status GROSS geschrieben wird erkannt (sb-v2-Bug: Vergleich gegen Kleinschreibung)", () => {
		resetLowTrust();
		assert.equal(applyTreatment("1", "RESTRICTED"), "restricted");
		assert.equal(isBanEvader("1") && isSuspicious("1"), true);
		assert.equal(applyTreatment("2", "ACTIVE_MONITORING"), "monitoring");
		assert.equal(isSuspicious("2") && !isBanEvader("2"), true);
		assert.equal(applyTreatment("1", "NO_TREATMENT"), "cleared");
		assert.equal(isBanEvader("1") || isSuspicious("1"), false);
		assert.equal(applyTreatment("3", "?"), null);
		markEvader("4");
		assert.equal(isBanEvader("4"), true);
	});

	it("lernt Domains und Promo-Formulierungen, kurze Treffer nicht", () => {
		const learned = promoVariants("Buy viewers at example.com", ["example.com", "a.b"]);
		assert.deepEqual(learned, ["example.com", "buy viewers"]);
	});

	it("sb.modules.moderation.lowTrust teilt den Zustand und stats() zaehlt ihn", () => {
		resetLowTrust();
		const module = new ModerationModule();
		module.lowTrust.applyTreatment("10", "RESTRICTED");
		module.lowTrust.applyTreatment("11", "ACTIVE_MONITORING");
		assert.deepEqual(module.stats().lowTrust, { suspicious: 2, banEvaders: 1 });
		assert.equal(module.lowTrust.isBanEvader("10"), true);
		resetLowTrust();
	});
});
