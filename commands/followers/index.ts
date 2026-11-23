import { declare } from "../../classes/command.ts";
import { uploadList } from "../../utils/haste.ts";
import { FOLLOWERS_CAP, fetchFollowers } from "../../utils/twitch-lists.ts";

/** Follower eines Accounts (sb-v2): Zahl immer, Login-Liste nur, wo der Bot moddet */
export default declare({
	Name: "followers",
	Aliases: ["fol"],
	Cooldown: 3000,
	Description: "Follower count of an account, with login list where the bot mods.",
	Usage: "followers [user]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function followers (context, target) {
		const display = context.displayName;
		const login = (target ?? context.user.Name).replace(/^[@#]+/, "").toLowerCase();

		let res;
		try {
			res = await fetchFollowers(login);
		}
		catch (e) {
			const message = (e instanceof Error) ? e.message : String(e);
			console.warn(`[followers] ${login}: ${message}`);
			return { reply: `@${display}, ${message}` };
		}

		if (!res) {
			return { reply: `@${display}, user "${login}" not found.` };
		}

		const count = res.total.toLocaleString("en-US");
		if (res.names.length === 0) {
			// Kein Fehler: die Liste gibt es nur fuer Moderatoren des Channels
			return { reply: `@${display}, ${login}: ${count} follower(s)` };
		}

		const capped = (res.names.length >= FOLLOWERS_CAP) ? ` (latest ${FOLLOWERS_CAP})` : "";
		try {
			const url = await uploadList(`Followers ${login} (latest first)`, res.names);
			return { reply: `@${display}, ${login}: ${count} follower(s)${capped} — ${url}` };
		}
		catch {
			return { reply: `@${display}, ${login}: ${count} follower(s)` };
		}
	},
	Dynamic_Description: null
});
