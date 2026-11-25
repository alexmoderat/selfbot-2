/**
 * Gesperrte User = globaler Supibot-Filter: Type "Blacklist" auf den User, ohne Channel/Command/Invocation/Platform.
 * Filter.execute ignoriert damit schon alle Befehle; Dashboard-Login und Bot-Beitritt pruefen denselben Filter
 * (alexmoderat, 25.11.2026: "Wir sollten ihn mal fuer mein bot Dashboard sperren"). Aufheben: Filter auf Active 0.
 */
type FilterLike = {
	Type: string; Active: boolean | number; User_Alias: number | null; Channel: number | null;
	Command: string | null; Invocation: string | null; Platform: number | null;
};

export const isGlobalUserBlock = (filter: FilterLike) => (
	filter.Type === "Blacklist" && Boolean(filter.Active) && filter.User_Alias !== null
	&& filter.Channel === null && filter.Command === null && filter.Invocation === null && filter.Platform === null
);

type BlockedUser = { Name: string; Twitch_ID: string | null; };

/** Trifft per Twitch-ID (auch nach Umbenennung) oder per Name */
export const matchesUser = (user: BlockedUser, who: { login?: string | null; twitchId?: string | null; }) => (
	Boolean(who.twitchId && user.Twitch_ID && String(user.Twitch_ID) === String(who.twitchId))
	|| Boolean(who.login && user.Name.toLowerCase() === who.login.toLowerCase())
);
