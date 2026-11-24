// Block 9 (Web) - reine Helfer der API, ohne Server, Netz und DB
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { bearerToken, isValidApiKey } from "../web/routes-v1.ts";
import { CATEGORY_LABELS, SCAM_REASON_PATTERN, formatDbUptime } from "../web/routes-public.ts";
import { JOIN_MESSAGE_DELAY, joinMessages } from "../singletons/channel-manager.ts";
import { COOKIE, LOGIN_COOKIE, parseCookies, requireSession } from "../web/sessions.ts";
import { escapeHtml, page } from "../web/html.ts";
import { toUserLocation } from "../utils/command-utils.ts";
import { buildAuthorizeUrl, USER_SCOPES } from "../utils/user-tokens.ts";

describe("Web", () => {
	it("API-Key nur als Bearer und nur exakt", () => {
		assert.equal(bearerToken("Bearer zzqkey"), "zzqkey");
		assert.equal(bearerToken("bearer   zzqkey "), "zzqkey");
		assert.equal(bearerToken("Basic zzq"), null);
		assert.equal(bearerToken(undefined), null);
		assert.equal(isValidApiKey("zzqkey", ["other", "zzqkey"]), true);
		assert.equal(isValidApiKey("zzqke", ["zzqkey"]), false);
		assert.equal(isValidApiKey(null, ["zzqkey"]), false);
		assert.equal(isValidApiKey("zzqkey", []), false);
	});

	it("DB-Uptime wie sb-v2", () => {
		assert.equal(formatDbUptime(59), "0m 59s");
		assert.equal(formatDbUptime(3 * 3600 + 61), "3h 1m 1s");
		assert.equal(formatDbUptime(8 * 86_400 + 5), "1w 1d 0h 0m 5s");
	});

	it("Scam-Gruende und Radar-Kategorien", () => {
		assert.match("Viewbot Services (auto)", SCAM_REASON_PATTERN);
		assert.match("Ban-Evader", SCAM_REASON_PATTERN);
		assert.doesNotMatch("spam", SCAM_REASON_PATTERN);
		assert.deepEqual(Object.keys(CATEGORY_LABELS), ["fm", "vb", "dc", "sm"]);
	});

	it("Login-Cookie gilt nicht als Dashboard-Sitzung", async () => {
		assert.notEqual(LOGIN_COOKIE, COOKIE);
		let status = 0;
		let nextCalled = false;
		const res = { status: (code: number) => { status = code; return { json: () => {} }; } };
		await requireSession({ headers: { cookie: `${LOGIN_COOKIE}=zzq` } } as never, res as never, () => { nextCalled = true; });
		assert.equal(status, 401);
		assert.equal(nextCalled, false);
	});

	it("Ort von der Website hat dieselbe Form wie !set location", () => {
		const result = { success: true as const, formatted: "Zzq, Zzqland", placeID: "1", location: { lat: 1, lng: 2 }, components: { locality: "Zzq" } };
		assert.deepEqual(toUserLocation(result, true), {
			formatted: "Zzq, Zzqland",
			placeID: "1",
			components: { country: "", locality: "Zzq", level1: undefined, level2: undefined },
			hidden: true,
			coordinates: { lat: 1, lng: 2 }
		});
	});

	it("Beitritt: drei Nachrichten, die erste haengt vom Mod-Status ab", () => {
		const [hint, commands, prefix] = joinMessages("zzqbot", false, "sb");
		assert.match(hint, /^@zzqbot bot has joined your channel, .* type in the chat: \/mod zzqbot$/);
		assert.match(commands, /type: sb CommandName\. All commands can be found here: https:\/\/auth\.alexmoderat\.eu\/dashboard#settings$/);
		assert.match(prefix, /^To use the bot commands and features, the trigger prefix is "sb".* \(max 3 characters\)\. Example of use: sb setprefix ! , sb setprefix \+ , sb setprefix bot$/);
		for (const message of joinMessages("zzqbot", false, "sb")) assert.ok(message.length <= 480);
		assert.equal(joinMessages("zzqbot", true, "sb")[0], "@zzqbot bot has joined your channel and is ready to use!");
		assert.ok(JOIN_MESSAGE_DELAY >= 3000 && JOIN_MESSAGE_DELAY <= 5000);
	});

	it("Cookies und HTML-Escaping", () => {
		assert.deepEqual(parseCookies({ headers: { cookie: "a=1; sbsession=zzq%20x" } } as never), { a: "1", sbsession: "zzq x" });
		assert.equal(escapeHtml("<b>\"x\"</b>"), "&lt;b&gt;&quot;x&quot;&lt;/b&gt;");
		assert.match(page("<x>"), /<h2>&lt;x&gt;<\/h2>/);
	});

	it("Autorisierungs-URL mit Redirect unter WEB_BASE_URL", () => {
		process.env.WEB_BASE_URL = "https://zzq.example/selfbot/";
		const url = new URL(buildAuthorizeUrl({ clientId: "zzqclient", redirectPath: "/callback", scopes: USER_SCOPES, state: "zzqstate", forceVerify: false }));
		assert.equal(url.searchParams.get("redirect_uri"), "https://zzq.example/selfbot/callback");
		assert.equal(url.searchParams.get("client_id"), "zzqclient");
		assert.match(url.searchParams.get("scope") ?? "", /channel:manage:broadcast/);
		assert.equal(url.searchParams.get("force_verify"), "false");
	});
});
