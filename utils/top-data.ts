import * as z from "zod";
import { getTwitchGameID } from "./command-utils.ts";
import { twitchStreamSchema } from "./schemas.ts";

/**
 * Beliebteste Kategorien und Streams auf Twitch als Daten fuer die Variablen {top_games} und {ts_*} der Custom Commands
 * (aus dem Live-Bot, util/top-data.js). ts_kind: nogame | empty | ok.
 */
const querySchema = z.array(z.object({
	data: z.object({
		directoriesWithTags: z.object({
			edges: z.array(z.object({ node: z.object({ displayName: z.string(), id: z.string(), name: z.string(), slug: z.string(), viewersCount: z.int() }) }))
		})
	})
}));

/** "Just Chatting (123k), Fortnite (80k), ..." - Top 10 nach Zuschauern */
export const getTopGames = async () => {
	const response = await core.Got.get("TwitchGQL")({
		url: "gql",
		method: "POST",
		responseType: "json",
		body: JSON.stringify([{
			operationName: "BrowsePage_AllDirectories",
			extensions: { persistedQuery: { version: 1, sha256Hash: "2f67f71ba89f3c0ed26a141ec00da1defecb2303595f5cda4298169549783d9e" } },
			variables: { limit: 10, tags: [], options: { sort: "VIEWER_COUNT" } }
		}])
	});

	return querySchema.parse(response.body)[0].data.directoriesWithTags.edges
		.map(({ node }) => `${node.displayName} (${Math.floor(node.viewersCount / 1000)}k)`)
		.join(", ");
};

export type TopStreams = { kind: "nogame" | "empty"; list?: undefined; } | { kind: "ok"; list: string; };

/** Top 10 Streams, mit Kategorie wie angegeben (Name muss exakt stimmen); "@login - Spiel (Zuschauer); ..." */
export const getTopStreams = async (gameName: string): Promise<TopStreams> => {
	// "first" ist der echte Helix-Parameter (Supibots "limit" kennt Helix nicht und liefert dann 20)
	const searchParams: Record<string, string> = { first: "10" };
	if (gameName) {
		const game = (await getTwitchGameID(gameName)).at(0);
		if (!game) {
			return { kind: "nogame" };
		}
		searchParams.game_id = game.id;
	}

	const response = await core.Got.get("Helix")({ url: "streams", searchParams });
	const { data } = twitchStreamSchema.parse(response.body);
	if (!response.ok || data.length === 0) {
		return { kind: "empty" };
	}

	const list = data
		.map(stream => `@${stream.user_login} ${(searchParams.game_id) ? "" : `- ${stream.game_name}`} (${stream.viewer_count.toLocaleString("en-US")})`)
		.join("; ");
	return { kind: "ok", list };
};
