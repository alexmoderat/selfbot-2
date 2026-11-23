import { ago, formatDuration } from "./duration.ts";
import { getChatRestrictedReasons, getUserProfile, isUsernameAvailable, type UserProfile } from "./twitch-gql.ts";

/**
 * Account-Infos zu einem Twitch-User als Daten fuer die Variablen {u_*} der Custom Commands (aus dem Live-Bot,
 * util/user-data.js). u_kind: usage | notfound | banned | ok.
 */
export type UserData = {
	kind: "usage" | "notfound" | "banned" | "ok";
	login: string;
	name?: string;
	display?: string;
	id?: string;
	created?: string;
	lastLiveAgo?: string;
	banType?: string;
	available?: string;
	color?: string;
	roles?: string;
	rolesCompact?: string;
	followers?: string;
	bio?: string;
	bioCompact?: string;
	tail?: string;
	tailCompact?: string;
	restricted?: string;
};

const ROLE_LABELS: readonly (readonly [keyof NonNullable<UserProfile["roles"]>, string])[] = [
	["isPartner", "Partner"],
	["isAffiliate", "Affiliate"],
	["isStaff", "Staff"],
	["isSiteAdmin", "Site Admin"],
	["isGlobalMod", "Global Mod"],
	["isExtensionsDeveloper", "Ext Dev"]
];

export const rolesOf = (roles: UserProfile["roles"], fallback: string) => {
	const found = ROLE_LABELS.filter(([key]) => roles?.[key]).map(([, label]) => label);
	return (found.length > 0) ? found.join(", ") : fallback;
};

const BAN_TYPES: Record<string, string> = { TOS_INDEFINITE: "indefinite", TOS_TEMPORARY: "temporary", DMCA: "dmca" };

export const oneLine = (text: string | null | undefined) => (text ?? "").trim().replaceAll(/\s+/g, " ");

// Bei "not found" dazu, ob der Name frei ist (ein nicht gefundener Name kann trotzdem reserviert oder zu kurz sein)
export const availableText = (available: boolean | null) => (
	(available === true) ? " · name is available!" : (available === false) ? " · name is not available (reserved or not allowed)" : ""
);

export const getUserData = async (login: string): Promise<UserData> => {
	if (!login) {
		return { kind: "usage", login };
	}

	const u = await getUserProfile(login);
	// GQL antwortet auch fuer nie existierende Logins mit "gesperrt", dann ohne Grund und ohne ID
	if (!u || (u.banned && u.banReason === "UNKNOWN" && !u.id)) {
		return { kind: "notfound", login, available: availableText(await isUsernameAvailable(login)) };
	}

	const base = {
		login: u.login,
		name: u.displayName || u.login,
		display: u.displayName,
		id: String(u.id ?? ""),
		created: ago(u.createdAt ?? ""),
		lastLiveAgo: ago(u.lastBroadcast?.startedAt ?? "")
	};
	if (u.banned) {
		return { ...base, kind: "banned", banType: BAN_TYPES[u.banReason ?? ""] ?? String(u.banReason ?? "unknown").toLowerCase() };
	}

	const bio = oneLine(u.bio);
	// Laeuft ein Stream, ersetzt er die "last live"-Angabe
	let tail = "";
	if (u.stream?.type === "live") {
		tail = ` · 🔴 playing: ${u.stream.game_name || "Unknown"} · viewers: ${u.stream.viewer_count.toLocaleString("en-US")}`
			+ ` · uptime: ${formatDuration(Date.now() - new Date(u.stream.started_at).getTime())}`;
	}
	else if (u.lastBroadcast?.startedAt) {
		tail = ` · last live: ${ago(u.lastBroadcast.startedAt)} ago`;
	}

	const reasons = await getChatRestrictedReasons(login);
	return {
		...base,
		kind: "ok",
		color: u.chatColor || "n/a",
		roles: rolesOf(u.roles, "User"),
		rolesCompact: rolesOf(u.roles, "none").toLowerCase(),
		followers: (u.followers !== null && u.followers !== undefined) ? ` · followers: ${u.followers.toLocaleString("en-US")}` : "",
		bio: (bio) ? (bio.length > 60 ? `${bio.slice(0, 57)}...` : bio) : "n/a",
		bioCompact: bio || "none",
		tail,
		tailCompact: (u.lastBroadcast?.startedAt) ? ` · last live: ${ago(u.lastBroadcast.startedAt)} ago` : "",
		restricted: (reasons?.includes("CHANNEL_HAS_CONSEQUENCE")) ? "1" : ""
	};
};
