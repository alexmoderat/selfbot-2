import { declare } from "../../classes/command.ts";
import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";
import { authLink, forceRefreshToken, getToken, getValidToken, helixAsUser } from "../../utils/user-tokens.ts";

/**
 * Wie lange ein User einem Channel folgt, aus sb-v2. channels/followers mit user_id braucht nur Mod-Rechte des Bots
 * im Ziel-Channel (moderator:read:followers) - der Normalfall. Fuer den Bot selbst geht channels/followed mit dem
 * eigenen Token ueberall. Sonst wie in sb-v2 der Token des Users aus /auth/<user> (Block 9), mit Auth-Link, wenn er fehlt.
 */

// Echte Kalenderdifferenz statt 30-Tage-Monaten (ninou2, 18.09.2026: "who got the right data" - StreamElements-Vergleich)
export const formatFollowDuration = (from: Date, to: Date) => {
	let years = to.getUTCFullYear() - from.getUTCFullYear();
	let months = to.getUTCMonth() - from.getUTCMonth();
	let days = to.getUTCDate() - from.getUTCDate();
	let hours = to.getUTCHours() - from.getUTCHours();

	if (hours < 0) {
		hours += 24;
		days -= 1;
	}
	if (days < 0) {
		days += new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 0)).getUTCDate();
		months -= 1;
	}
	if (months < 0) {
		months += 12;
		years -= 1;
	}

	// ninou2, 18.09.2026: "NO hours tho" - alle Einheiten wie StreamElements, keine Kappung auf zwei
	const parts = [];
	if (years > 0) parts.push(`${years} year${(years > 1) ? "s" : ""}`);
	if (months > 0) parts.push(`${months} month${(months > 1) ? "s" : ""}`);
	if (days > 0) parts.push(`${days} day${(days > 1) ? "s" : ""}`);
	if (hours > 0) parts.push(`${hours} hour${(hours > 1) ? "s" : ""}`);

	return (parts.length > 0) ? parts.join(", ") : "less than an hour";
};

export const formatFollowDate = (date: Date) => date.toLocaleString("en-GB", {
	day: "2-digit", month: "2-digit", year: "numeric",
	hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC"
});

type FollowPage = { data: { followed_at: string; }[]; };

export default declare({
	Name: "followage",
	Aliases: ["fa"],
	Cooldown: 3000,
	Description: "How long a user has followed a channel. No arguments: you in this channel.",
	Usage: "followage [user] [channel]",
	Flags: ["mod"],
	Params: [],
	Whitelist_Response: null,
	Code: async function followage (context, userArg, channelArg) {
		const display = context.displayName;
		const targetUser = (userArg ?? context.user.Name).toLowerCase().replace("@", "");
		const targetChannel = (channelArg ?? context.channel?.Name ?? "").toLowerCase().replace("#", "");

		const [broadcaster, user] = await Promise.all([
			(targetChannel) ? fetchTwitchUser(targetChannel) : null,
			fetchTwitchUser(targetUser)
		]);
		if (!broadcaster) {
			return { reply: `@${display}, channel "${targetChannel}" not found.` };
		}
		if (!user) {
			return { reply: `@${display}, user "${targetUser}" not found.` };
		}

		let response = await core.Got.get("Helix")<FollowPage>({
			url: "channels/followers",
			searchParams: { broadcaster_id: broadcaster.id, user_id: user.id }
		});

		if ((response.statusCode === 401 || response.statusCode === 403) && user.id === sb.Platform.getAsserted("twitch").selfId) {
			response = await core.Got.get("Helix")<FollowPage>({
				url: "channels/followed",
				searchParams: { user_id: user.id, broadcaster_id: broadcaster.id }
			});
		}

		if (response.statusCode === 401 || response.statusCode === 403) {
			// Bot ist dort kein Mod - ueber den eigenen Token des Users (channels/followed)
			const reauth = { reply: `@${display}, token expired. Re-authorize: ${authLink(targetUser)}` };
			let token = await getValidToken(targetUser);
			if (!token) {
				return (await getToken(targetUser))
					? reauth
					: { reply: `@${display}, ${targetUser} hasn't authorized yet: ${authLink(targetUser)}` };
			}

			const followed = { url: "channels/followed", searchParams: { user_id: user.id, broadcaster_id: broadcaster.id } };
			response = await helixAsUser<FollowPage>(token, followed);
			if (response.statusCode === 401) {
				token = await forceRefreshToken(targetUser);
				if (!token) {
					return reauth;
				}
				response = await helixAsUser<FollowPage>(token, followed);
				if (response.statusCode === 401) {
					return reauth;
				}
			}
		}

		if (!response.ok) {
			throw new Error(`Helix followers: ${response.statusCode}`);
		}

		const entry = response.body.data[0];
		if (!entry) {
			return { reply: `@${display}, ${user.display_name} does not follow ${broadcaster.display_name}.` };
		}

		const followedDate = new Date(entry.followed_at);
		return {
			reply: `@${display}, ${user.display_name} has followed ${broadcaster.display_name} for ${formatFollowDuration(followedDate, new Date())}. (since ${formatFollowDate(followedDate)} UTC)`
		};
	},
	Dynamic_Description: null
});
