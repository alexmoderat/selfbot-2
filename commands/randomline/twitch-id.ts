import { fetchTwitchUser } from "../../platforms/twitch-utils.ts";

/** Twitch-ID zu einem Login: bekannter User zuerst, sonst Helix */
export const fetchUserTwitchId = async (login: string): Promise<string | null> => {
	const known = await sb.User.get(login);
	if (known?.Twitch_ID) {
		return known.Twitch_ID;
	}

	return (await fetchTwitchUser(login).catch(() => null))?.id ?? null;
};
