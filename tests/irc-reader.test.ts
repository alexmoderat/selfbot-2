// IRC-Adapter: Umwandlung der dank-twitch-irc-Nachrichten ins EventSub-Format, ohne Verbindung
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseTwitchMessage, type PrivmsgMessage, type UsernoticeMessage } from "@kararty/dank-twitch-irc";

import { toChatMessageEvent, toChatNotificationEvent } from "../singletons/irc-reader.ts";

const PRIVMSG = "@badge-info=subscriber/14;badges=subscriber/12,vip/1;color=#FF0000;emotes=;flags=;mod=0;subscriber=0;turbo=0;user-type=;display-name=ZzqUser;first-msg=1;id=abc-123;"
	+ "room-id=555;user-id=777;reply-parent-msg-id=parent-1;tmi-sent-ts=1700000000000 :zzquser!zzquser@zzquser.tmi.twitch.tv PRIVMSG #zzqchan :@other zzq hallo welt";

describe("IRC-Adapter", () => {
	it("PRIVMSG -> channel.chat.message mit Badges, Antwort und Message-ID", () => {
		const event = toChatMessageEvent(parseTwitchMessage(PRIVMSG) as PrivmsgMessage);
		assert.equal(event.broadcaster_user_id, "555");
		assert.equal(event.broadcaster_user_login, "zzqchan");
		assert.equal(event.chatter_user_login, "zzquser");
		assert.equal(event.chatter_user_name, "ZzqUser");
		assert.equal(event.message_id, "abc-123");
		assert.equal(event.message?.text, "@other zzq hallo welt");
		assert.deepEqual(event.reply, { parent_message_id: "parent-1" });
		assert.deepEqual(event.badges, [{ set_id: "subscriber", id: "12", info: "14" }, { set_id: "vip", id: "1", info: "" }]);
	});

	it("/me wird Typ action ohne ACTION-Klammer", () => {
		const action = PRIVMSG.replace(":@other zzq hallo welt", ":\u0001ACTION winkt\u0001");
		const event = toChatMessageEvent(parseTwitchMessage(action) as PrivmsgMessage);
		assert.equal(event.message_type, "action");
		assert.equal(event.message?.text, "winkt");
	});

	it("USERNOTICE raid und resub", () => {
		const base = "@badge-info=;badges=;color=#00FF00;emotes=;flags=;mod=0;subscriber=0;turbo=0;user-type=;display-name=Raider;id=n1;room-id=555;user-id=888;login=raider;tmi-sent-ts=1700000000000;system-msg=x;";
		const raid = parseTwitchMessage(`${base}msg-id=raid;msg-param-login=raider;msg-param-displayName=Raider;msg-param-viewerCount=42 :tmi.twitch.tv USERNOTICE #zzqchan`) as UsernoticeMessage;
		assert.equal(toChatNotificationEvent(raid)?.raid?.viewer_count, 42);

		const resub = parseTwitchMessage(`${base}msg-id=resub;msg-param-cumulative-months=7;msg-param-sub-plan=1000 :tmi.twitch.tv USERNOTICE #zzqchan :danke`) as UsernoticeMessage;
		const event = toChatNotificationEvent(resub);
		assert.equal(event?.notice_type, "resub");
		assert.equal(event?.resub?.cumulative_months, 7);
		assert.equal(event?.message?.text, "danke");
	});

	it("unbekannter USERNOTICE-Typ wird ignoriert", () => {
		const ritual = parseTwitchMessage("@badge-info=;badges=;color=#00FF00;emotes=;flags=;mod=0;subscriber=0;turbo=0;user-type=;display-name=A;id=n2;room-id=555;user-id=1;login=a;tmi-sent-ts=1700000000000;system-msg=x;msg-id=ritual;msg-param-ritual-name=new_chatter :tmi.twitch.tv USERNOTICE #zzqchan") as UsernoticeMessage;
		assert.equal(toChatNotificationEvent(ritual), null);
	});
});

describe("IRC-Ereignisse wie DontAddThisBot", () => {
	it("CLEARCHAT auf den Bot und USERSTATE-Rolle werden gelesen", () => {
		const ban = parseTwitchMessage("@room-id=1;target-user-id=2;tmi-sent-ts=1 :tmi.twitch.tv CLEARCHAT #chan :alexmoderat") as unknown as { targetUsername: string; banDuration?: number; };
		assert.equal(ban.targetUsername, "alexmoderat");
		assert.equal(ban.banDuration, undefined);
		const timeout = parseTwitchMessage("@ban-duration=600;room-id=1;target-user-id=2;tmi-sent-ts=1 :tmi.twitch.tv CLEARCHAT #chan :alexmoderat") as unknown as { banDuration?: number; };
		assert.equal(timeout.banDuration, 600);
		const state = parseTwitchMessage("@badge-info=;badges=moderator/1;color=;display-name=x;emote-sets=0;mod=1;subscriber=0;turbo=0;user-type=mod :tmi.twitch.tv USERSTATE #chan") as unknown as { badges: { hasModerator: boolean; hasVIP: boolean; }; };
		assert.equal(state.badges.hasModerator, true);
		assert.equal(state.badges.hasVIP, false);
	});
});
