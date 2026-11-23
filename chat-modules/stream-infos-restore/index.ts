import { defineChatModule } from "../../classes/chat-module.ts";
import { describeFailure, searchGameId, updateBroadcastSettings } from "../../utils/broadcast-settings.ts";
import { rolesFromBadges } from "../../utils/text-analysis.ts";

/**
 * Gegenstueck zu !sic: fuegt ein Mod/der Broadcaster die gespeicherte !sic-Antwort wieder in den Chat ein, setzt der
 * Bot Kategorie und Titel genau so zurueck. ninou2, 27.10.2026: "i type the command !sic", "i copy pasta in the chat",
 * "now i change to title and category 2", "before i end stream i type again !sic and copy pasta bot response in the
 * chat" - sie will dabei nichts tippen. Das Aufheben selbst (Zeile mit den gerade aktiven Werten) bleibt still.
 */
// Vorspann der !sic-Antwort ("the current stream infos are :") oder eines Speicherplatzes ("stream infos are :")
const PATTERN = /^(?:(?:the current )?stream infos are\s*:\s*)?\/setgame\s+(.+?)\s+\/settitle\s+(.+)$/i;

export const parseStreamInfosLine = (message: string) => {
	const match = PATTERN.exec(message.trim());
	return (match) ? { game: match[1].trim(), title: match[2].trim() } : null;
};

/** Genauer Name zuerst (Helix games), sonst wie setgame der erste Suchtreffer */
const findGame = async (name: string) => {
	const exact = await core.Got.get("Helix")<{ data?: { id: string; name: string; }[]; }>({
		url: "games",
		searchParams: { name }
	});
	const game = exact.body.data?.[0];
	if (exact.ok && game) {
		return { id: game.id, name: game.name };
	}

	const id = await searchGameId(name);
	return (id) ? { id, name } : null;
};

export default defineChatModule({
	name: "stream-infos-restore",
	description: "Restores category and title when a mod pastes a !sic response back into chat.",
	scope: "global",
	handlers: {
		message: async (context) => {
			const { channel, user, message, data } = context;
			const parsed = parseStreamInfosLine(message);
			if (!parsed || !channel.writable) {
				return;
			}

			const roles = rolesFromBadges(user.Name, data.badges);
			if (!roles.isMod && !roles.isBroadcaster) {
				return;
			}

			// Beim Aufheben postet ninou2 die Zeile mit den gerade aktiven Werten - dann still bleiben, nichts aendern
			const current = await core.Got.get("Helix")<{ data?: { game_name: string; title: string; }[]; }>({
				url: "channels",
				searchParams: { broadcaster_id: channel.Specific_ID ?? "" }
			});
			const now = current.body.data?.[0];
			if (now && now.game_name.toLowerCase() === parsed.game.toLowerCase() && now.title.trim() === parsed.title) {
				return;
			}

			const display = data.displayName;
			const game = await findGame(parsed.game);
			if (!game) {
				await channel.send(`@${display}, game "${parsed.game}" not found.`);
				return;
			}

			const result = await updateBroadcastSettings(channel, { title: parsed.title, gameId: game.id, gameName: game.name });
			await channel.send((result.ok)
				? `@${display}, stream infos restored: "${game.name}" - "${parsed.title}"`
				: describeFailure(result, display));
		}
	}
});
