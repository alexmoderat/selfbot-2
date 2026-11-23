import type { SupiDate } from "supi-core";
import { ivrUserDataSchema } from "./schemas.ts";

/**
 * Wo und wann ein User zuletzt im Chat war (Command stalk), als Daten fuer die Variablen {s_*} der Custom Commands
 * (aus dem Live-Bot, util/stalk-data.js). s_kind: usage | nouser | self | bot | never | nochannel | banned | ok.
 * Opt-out/Block gelten ueber die Flags des Custom Commands. Basis sind die Channels, in denen dieser Bot mitliest.
 */
export type StalkData = {
	kind: "usage" | "nouser" | "self" | "bot" | "never" | "nochannel" | "banned" | "ok";
	emote?: string;
	first?: string;
	who?: string;
	ago?: string;
	channel?: string;
	text?: string;
};

const omittedBanReasons = new Set(["TOS_TEMPORARY", "TOS_INDEFINITE"]);

export const getStalk = async (input: { userRaw: string; senderName?: string; hasChannel: boolean; }): Promise<StalkData> => {
	if (!input.userRaw) {
		return { kind: "usage", emote: "👀" };
	}

	const target = await sb.User.get(input.userRaw);
	if (!target) {
		return { kind: "nouser" };
	}
	else if (target.Name === input.senderName?.toLowerCase() && input.hasChannel) {
		return { kind: "self", emote: "👀" };
	}
	else if (target.Name === sb.Platform.getAsserted("twitch").selfName.toLowerCase()) {
		return { kind: "bot", emote: "🤖" };
	}

	const last = await core.Query.getRecordset<{ Text: string | null; Date: SupiDate; ChannelID: number; } | undefined>(rs => rs
		.select("Last_Message_Text AS Text", "Last_Message_Posted AS Date", "Channel AS ChannelID")
		.from("selfbot2_data", "Message_Meta_User_Alias")
		.where("User_Alias = %n", target.ID)
		.orderBy("Last_Message_Posted DESC")
		.limit(1)
		.single()
	);
	if (!last) {
		return { kind: "never", first: core.Utils.timeDelta(target.Started_Using) };
	}

	const channel = sb.Channel.get(last.ChannelID);
	if (!channel) {
		return { kind: "nochannel" };
	}

	// Gesperrte Twitch-Accounts (TOS) in Twitch-Channels nicht stalken, schuetzt den Bot vor Bans
	if (target.Twitch_ID && input.hasChannel) {
		const response = await core.Got.get("IVR")({ url: "v2/twitch/user", searchParams: { id: target.Twitch_ID } });
		const info = ivrUserDataSchema.safeParse(response.body).data?.at(0);
		if (info?.banned && omittedBanReasons.has(info.banReason ?? "")) {
			return { kind: "banned" };
		}
	}

	return {
		kind: "ok",
		who: (target.Name === input.senderName?.toLowerCase()) ? "You were" : "That user was",
		ago: core.Utils.timeDelta(last.Date),
		channel: channel.Name,
		text: last.Text ?? ""
	};
};
