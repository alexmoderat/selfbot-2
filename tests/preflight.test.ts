import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { joinMinutes, missingEnv, missingScopes, modeSummary, worst } from "../utils/preflight.ts";

const base = { MARIA_USER: "u", MARIA_PASSWORD: "p", MARIA_HOST: "h", REDIS_HOST: "r" };

describe("preflight", () => {
	it(".env: Pflichtwerte und beide Token-Wege", () => {
		assert.ok(missingEnv({}).length >= 4);
		assert.deepEqual(missingEnv({ ...base, TWITCH_USER_TOKEN: "t", TWITCH_USER_CLIENT_ID: "c" }), []);
		assert.deepEqual(missingEnv({ ...base, TWITCH_CLIENT_ID: "c", TWITCH_CLIENT_SECRET: "s", TWITCH_REFRESH_TOKEN: "r" }), []);
		assert.equal(missingEnv({ ...base, TWITCH_USER_TOKEN: "t" }).length, 1, "fester Token braucht eine Client-ID");
		assert.deepEqual(missingEnv({ ...base, TWITCH_USER_TOKEN: "t", TWITCH_CLIENT_ID: "c" }), [], "Client-ID der App genuegt");
	});

	it("fehlende Scopes", () => {
		assert.deepEqual(missingScopes(["chat:read", "chat:edit"], ["chat:read", "chat:edit"]), []);
		assert.deepEqual(missingScopes(["chat:read"], ["chat:read", "channel:moderate"]), ["channel:moderate"]);
	});

	it("Modes, Join-Dauer, Gesamtergebnis", () => {
		assert.equal(modeSummary([{ Mode: "Inactive", Count: 115 }, { Mode: "Moderator", Count: 232n }]), "Inactive 115, Moderator 232");
		assert.equal(modeSummary([]), "keine Channels");
		assert.equal(joinMinutes(365, "default"), 4);
		assert.equal(joinMinutes(365, "verifiedBot"), 1);
		assert.equal(joinMinutes(20, "default"), 1);
		assert.equal(worst([{ name: "a", status: "ok", detail: "" }, { name: "b", status: "warn", detail: "" }]), "warn");
		assert.equal(worst([{ name: "a", status: "warn", detail: "" }, { name: "b", status: "fail", detail: "" }]), "fail");
		assert.equal(worst([]), "ok");
	});
});
