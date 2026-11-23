// IRC-Mitleser (Block 10): Zeilen-Parser und Umwandlung ins EventSub-Format, ohne Verbindung
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { parseBadges, parseIrcLine, toChatMessageEvent, toChatNotificationEvent } from "../singletons/irc-reader.ts";

const PRIVMSG = "@badge-info=subscriber/14;badges=subscriber/12,vip/1;color=#FF0000;display-name=ZzqUser;first-msg=1;id=abc-123;"
	+ "room-id=555;user-id=777;reply-parent-msg-id=parent-1;reply-parent-user-login=other :zzquser!zzquser@zzquser.tmi.twitch.tv PRIVMSG #zzqchan :@other zzq hallo welt";

describe("IRC-Mitleser", () => {
	it("Zeile mit Tags, Prefix und Text", () => {
		const line = parseIrcLine("@a=1;b=x\\sy;c :nick!nick@host PRIVMSG #chan :hello : world");
		assert.deepEqual(line?.tags, { a: "1", b: "x y", c: "" });
		assert.equal(line?.prefix, "nick!nick@host");
		assert.equal(line?.command, "PRIVMSG");
		assert.deepEqual(line?.params, ["#chan", "hello : world"]);
		assert.deepEqual(parseIrcLine("PING :tmi.twitch.tv"), { tags: {}, prefix: null, command: "PING", params: ["tmi.twitch.tv"] });
		assert.equal(parseIrcLine("   "), null);
	});

	it("PRIVMSG -> channel.chat.message mit Badges, Antwort und Message-ID", () => {
		const event = toChatMessageEvent(parseIrcLine(PRIVMSG)!);
		assert.equal(event?.broadcaster_user_id, "555");
		assert.equal(event?.broadcaster_user_login, "zzqchan");
		assert.equal(event?.chatter_user_login, "zzquser");
		assert.equal(event?.chatter_user_name, "ZzqUser");
		assert.equal(event?.message_id, "abc-123");
		assert.equal(event?.message.text, "@other zzq hallo welt");
		assert.deepEqual(event?.reply, { parent_message_id: "parent-1" });
		assert.deepEqual(event?.badges, [{ set_id: "subscriber", id: "12", info: "14" }, { set_id: "vip", id: "1", info: "" }]);
	});

	it("/me ohne ACTION-Klammer, ohne Pflicht-Tags kein Event", () => {
		const line = parseIrcLine("@id=x;room-id=1;user-id=2;display-name=A :a!a@a PRIVMSG #c :\u0001ACTION winkt\u0001")!;
		assert.equal(toChatMessageEvent(line)?.message.text, "winkt");
		assert.equal(toChatMessageEvent(line)?.message_type, "action");
		assert.equal(toChatMessageEvent(parseIrcLine(":a!a@a PRIVMSG #c :hi")!), null);
		assert.deepEqual(parseBadges("", ""), []);
	});

	it("USERNOTICE sub/subgift/raid, andere Typen ignoriert", () => {
		const gift = toChatNotificationEvent(parseIrcLine("@msg-id=subgift;room-id=5;user-id=6;login=gifter;display-name=Gifter;msg-param-recipient-display-name=Empf;msg-param-recipient-user-name=empf;msg-param-sub-plan=1000 :tmi.twitch.tv USERNOTICE #c")!);
		assert.equal(gift?.notice_type, "sub_gift");
		assert.equal(gift?.sub_gift?.recipient_user_name, "Empf");
		const raid = toChatNotificationEvent(parseIrcLine("@msg-id=raid;room-id=5;login=r;display-name=R;msg-param-login=r;msg-param-displayName=R;msg-param-viewerCount=12 :tmi.twitch.tv USERNOTICE #c")!);
		assert.equal(raid?.raid?.viewer_count, 12);
		assert.equal(toChatNotificationEvent(parseIrcLine("@msg-id=announcement;room-id=5 :tmi.twitch.tv USERNOTICE #c :x")!), null);
	});
});
