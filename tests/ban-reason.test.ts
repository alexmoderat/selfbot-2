// Aus sb-v2 uebernommen (tests/ban-reason.test.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAutoBanReason, formatBanphraseReason, BANPHRASE_REASONS, localizeViewbotReason, validateBanphraseReason } from "../utils/ban-reason.ts";

test("formatAutoBanReason: Grund + Bot-Name", () => {
	assert.equal(
		formatAutoBanReason("Coordinated spam attack detected", "alexmoderat"),
		"Automated Ban by alexmoderat - Coordinated spam attack detected",
	);
});

test("formatBanphraseReason: Format der Banphrasen-Begruendung", () => {
	assert.equal(
		formatBanphraseReason("seller bot 1", "alexmoderat"),
		"Triggered banphrase: seller bot 1 (Automated by alexmoderat)",
	);
});

test("localizeViewbotReason: \"Viewbot Services\" wird ausser in ninou2 zu \"seller bot\"", () => {
	assert.equal(localizeViewbotReason("somechannel", "Viewbot Services"), "seller bot");
	assert.equal(localizeViewbotReason("ninou2", "Viewbot Services"), "Viewbot Services");
});

test("localizeViewbotReason: andere Gruende bleiben unveraendert", () => {
	assert.equal(localizeViewbotReason("somechannel", "seller bot 12"), "seller bot 12");
});

test("validateBanphraseReason: verlangt einen Grund mit mindestens 3 Zeichen, der nicht die Phrase selbst ist", () => {
	assert.equal(validateBanphraseReason("Racism / slur", "nigii"), null);
	assert.equal(validateBanphraseReason("", "nigii"), "a reason is required");
	assert.equal(validateBanphraseReason("   ", "nigii"), "a reason is required");
	assert.equal(validateBanphraseReason(undefined, "nigii"), "a reason is required");
	assert.match(validateBanphraseReason("ab", "nigii") ?? "", /at least 3/);
	assert.match(validateBanphraseReason("NIGII", "nigii") ?? "", /phrase itself/);
});

test("BANPHRASE_REASONS: jeder feste Grund besteht die Pflicht-Pruefung, Viewbot ausserhalb von ninou2 als seller bot", () => {
	for (const reason of BANPHRASE_REASONS) {
		assert.equal(validateBanphraseReason(reason, "x"), null, reason);
	}
	assert.equal(new Set(BANPHRASE_REASONS).size, BANPHRASE_REASONS.length);
	assert.equal(localizeViewbotReason("ninou2", "Viewbot Services"), "Viewbot Services");
	assert.equal(localizeViewbotReason("yaytim_ayo", "Viewbot Services"), "seller bot");
});
