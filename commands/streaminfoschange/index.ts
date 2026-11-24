import { declare, type Context } from "../../classes/command.ts";
import { parseStreamInfosLine } from "../../chat-modules/stream-infos-restore/index.ts";

type ChannelInfoResponse = { data?: { game_name: string; title: string; }[]; };
type StreamInfos = { game: string; title: string; };

/**
 * Aktuelle Stream-Infos als fertige /setgame- und /settitle-Zeile zum Kopieren (ninou2, 27.10.2026: "command
 * !streamInfosChange !sic", "the response : the current stream infos are : /setgame CURRENTgameName /settitle
 * CurrentStreamTitle") - Text woertlich. Einfuegen der Zeile setzt beides zurueck (Modul stream-infos-restore).
 *
 * Speicherplaetze (ninou2, 27.10.2026): "!csi save /setgame ... /settitle ... "1"" ("1" being save slot), "!csi 1" ->
 * "stream infos are : /setgame ... /settitle ...", "!csi delete 1", mehrere Plaetze ("slot : 1 - 2 - 4").
 * "!csi save 1" ohne Infos speichert die gerade aktiven (sie will nichts tippen). Mit Infos muss der Platz in
 * Anfuehrungszeichen stehen - sonst waere "part 07" am Titelende nicht von einem Platz zu unterscheiden.
 */
// !csi2/!sic2/!sci2 (ninou2, 13.11.2026: "the response should be : the current stream infos are : !setgame ... !settitle ...")
export const formatStreamInfosChange = (game: string, title: string, bang = false) => `the current stream infos are : ${(bang) ? "!" : "/"}setgame ${game} ${(bang) ? "!" : "/"}settitle ${title}`;
export const formatSavedStreamInfos = (game: string, title: string, bang = false) => `stream infos are : ${(bang) ? "!" : "/"}setgame ${game} ${(bang) ? "!" : "/"}settitle ${title}`;

const SLOT_PATTERN = /^[\p{L}\p{N}_-]{1,20}$/u;
const QUOTED_SLOT = /\s*["“”](?<slot>[^"“”]{1,20})["“”]\s*$/;

/** "save"-Argumente -> Platz und Infos (null = die gerade aktiven), oder null bei falscher Eingabe */
export const parseSaveArgs = (args: readonly string[]): { slot: string; infos: StreamInfos | null; } | null => {
	const text = args.join(" ").trim();
	if (SLOT_PATTERN.test(text.replaceAll(/["“”]/g, "")) && !text.includes(" ")) {
		return { slot: text.replaceAll(/["“”]/g, "").toLowerCase(), infos: null };
	}

	const quoted = QUOTED_SLOT.exec(text);
	const slot = quoted?.groups?.slot.trim();
	if (!quoted || !slot || !SLOT_PATTERN.test(slot)) {
		return null;
	}

	const infos = parseStreamInfosLine(text.slice(0, quoted.index));
	return (infos) ? { slot: slot.toLowerCase(), infos } : null;
};

const fetchCurrent = async (broadcasterId: string): Promise<StreamInfos | null> => {
	const response = await core.Got.get("Helix")<ChannelInfoResponse>({
		url: "channels",
		searchParams: { broadcaster_id: broadcasterId }
	});
	const info = response.body.data?.[0];
	return (response.ok && info) ? { game: info.game_name, title: info.title } : null;
};

const isManager = async (context: Context) => {
	const permissions = await context.getUserPermissions();
	return permissions.administrator || permissions.channelOwner || permissions.moderator;
};

export default declare({
	Name: "streaminfoschange",
	// csi/sci: so vertippt sich ninou2 dauernd ("!csi", "!sci" beim Erklaeren, 27.10.2026)
	Aliases: ["sic", "csi", "sci", "sic2", "csi2", "sci2"],
	Cooldown: 5000,
	Description: "Posts the channel's current category and title as ready-to-copy /setgame and /settitle commands, and keeps saved slots of them.",
	Usage: "sic | sic <slot> | sic save <slot> | sic save /setgame <game> /settitle <title> \"<slot>\" | sic delete <slot> (also csi, sci; csi2 = same with !setgame/!settitle)",
	Flags: [],
	Params: [],
	Whitelist_Response: null,
	Code: async function streamInfosChange (context, action, ...args) {
		const channel = context.channel;
		if (!channel?.Specific_ID || context.platform.name !== "twitch") {
			return { success: false, reply: "This command only works in a Twitch channel." };
		}

		const display = context.displayName;
		const bang = /2$/.test(context.invocation);
		const slots = (await channel.getDataProperty("streamInfoSlots")) ?? {};
		const keyword = action?.toLowerCase();

		if (keyword === "save" || keyword === "delete") {
			if (!(await isManager(context))) {
				return { success: false, reply: `@${display}, only mods and the channel owner can change saved slots.` };
			}

			if (keyword === "delete") {
				const slot = args[0]?.replaceAll(/["“”]/g, "").toLowerCase();
				if (!slot) {
					return { success: false, reply: `@${display}, Usage: ${context.invocation} delete <slot>` };
				}
				else if (!slots[slot]) {
					return { success: false, reply: `@${display}, slot ${slot} is already empty.` };
				}

				delete slots[slot];
				await channel.setDataProperty("streamInfoSlots", slots);
				return { reply: `@${display}, deleted slot ${slot}.` };
			}

			const parsed = parseSaveArgs(args);
			if (!parsed) {
				return { success: false, reply: `@${display}, Usage: ${context.invocation} save <slot> (saves the current infos) | ${context.invocation} save /setgame <game> /settitle <title> "<slot>"` };
			}

			const infos = parsed.infos ?? await fetchCurrent(channel.Specific_ID);
			if (!infos) {
				return { success: false, reply: `@${display}, could not fetch the current stream infos.` };
			}

			slots[parsed.slot] = infos;
			await channel.setDataProperty("streamInfoSlots", slots);
			return { reply: `@${display}, saved to slot ${parsed.slot}: ${formatSavedStreamInfos(infos.game, infos.title, bang)}` };
		}

		if (action) {
			const slot = action.replaceAll(/["“”]/g, "").toLowerCase();
			const saved = slots[slot];
			if (!saved) {
				const used = Object.keys(slots);
				return {
					success: false,
					reply: `@${display}, slot ${slot} is empty.${(used.length > 0) ? ` Saved slots: ${used.join(", ")}` : ""}`
				};
			}

			return { reply: formatSavedStreamInfos(saved.game, saved.title, bang) };
		}

		const current = await fetchCurrent(channel.Specific_ID);
		if (!current) {
			return { success: false, reply: "Could not fetch the current stream infos." };
		}

		return { reply: formatStreamInfosChange(current.game, current.title, bang) };
	},
	Dynamic_Description: null
});
