import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { isBlockedUser } from "../singletons/blocked-users.ts";

// Dashboard-Sitzungen (Cookie sbsession, 7 Tage), aus sb-v2s sessions-maria
// 90 statt 7 Tage: einmal anmelden soll reichen (ninou2, 27.10.2026)
export const SESSION_TTL = 90 * 24 * 60 * 60 * 1000;
export const COOKIE = "sbsession";

export type WebSession = { username: string; userId: string | null; channel: string; displayName: string | null; };
export type SessionRequest = Request & { sess?: WebSession; };

// Reiner Twitch-Login fuer die Befehlsseite (ninou2, 03.11.2026: "add a log in button"): eigene Tabelle und eigenes Cookie,
// damit ein Login-Token nie als Dashboard-Sitzung gilt - /add-bot laesst den Bot beitreten, das soll kein Login ausloesen
export const LOGIN_COOKIE = "sblogin";
export type WebLogin = { username: string; userId: string; displayName: string | null; };

export const parseCookies = (req: Request): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const part of (req.headers.cookie ?? "").split(";")) {
		const [key, ...value] = part.split("=");
		if (key.trim()) {
			out[key.trim()] = decodeURIComponent(value.join("=").trim());
		}
	}
	return out;
};

export const createSession = async (data: WebSession) => {
	const token = randomBytes(32).toString("hex");
	const row = await core.Query.getRow("selfbot2_data", "Web_Session");
	row.setValues({
		Token: token,
		Username: data.username,
		User_ID: data.userId,
		Channel: data.channel,
		Display_Name: data.displayName,
		Expires: Date.now() + SESSION_TTL
	});
	await row.save({ skipLoad: true });
	return token;
};

export const getSession = async (token: string): Promise<WebSession | null> => {
	type Row = { Username: string; User_ID: string | null; Channel: string; Display_Name: string | null; Expires: number; };
	const row = await core.Query.getRecordset<Row | undefined>(rs => rs
		.select("Username", "User_ID", "Channel", "Display_Name", "Expires")
		.from("selfbot2_data", "Web_Session")
		.where("Token = %s", token)
		.single()
	);
	if (!row || Number(row.Expires) < Date.now() || await isBlockedUser({ login: row.Username, twitchId: row.User_ID })) {
		return null;
	}
	return { username: row.Username, userId: row.User_ID, channel: row.Channel, displayName: row.Display_Name };
};

export const createLogin = async (data: WebLogin) => {
	const token = randomBytes(32).toString("hex");
	const row = await core.Query.getRow("selfbot2_data", "Web_Login");
	row.setValues({
		Token: token,
		Username: data.username,
		User_ID: data.userId,
		Display_Name: data.displayName,
		Expires: Date.now() + SESSION_TTL
	});
	await row.save({ skipLoad: true });
	return token;
};

export const getLogin = async (token: string): Promise<WebLogin | null> => {
	type Row = { Username: string; User_ID: string; Display_Name: string | null; Expires: number; };
	const row = await core.Query.getRecordset<Row | undefined>(rs => rs
		.select("Username", "User_ID", "Display_Name", "Expires")
		.from("selfbot2_data", "Web_Login")
		.where("Token = %s", token)
		.single()
	);
	if (!row || Number(row.Expires) < Date.now() || await isBlockedUser({ login: row.Username, twitchId: row.User_ID })) {
		return null;
	}
	return { username: row.Username, userId: row.User_ID, displayName: row.Display_Name };
};

export const deleteLogin = async (token: string) => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Web_Login WHERE Token = '${core.Query.escapeString(token)}'`);
};

/** Wer auf der Befehlsseite angemeldet ist: reiner Login oder bestehende Dashboard-Sitzung */
export const currentLogin = async (req: Request): Promise<{ username: string; displayName: string | null; } | null> => {
	const cookies = parseCookies(req);
	const login = (cookies[LOGIN_COOKIE]) ? await getLogin(cookies[LOGIN_COOKIE]).catch(() => null) : null;
	if (login) {
		return { username: login.username, displayName: login.displayName };
	}
	const session = (cookies[COOKIE]) ? await getSession(cookies[COOKIE]).catch(() => null) : null;
	return (session) ? { username: session.username, displayName: session.displayName } : null;
};

export const deleteSession = async (token: string) => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Web_Session WHERE Token = '${core.Query.escapeString(token)}'`);
};

export const cleanExpiredSessions = async () => {
	await core.Query.raw(`DELETE FROM selfbot2_data.Web_Session WHERE Expires < ${Date.now()}`);
	await core.Query.raw(`DELETE FROM selfbot2_data.Web_Login WHERE Expires < ${Date.now()}`);
};

export const requireSession = async (req: SessionRequest, res: Response, next: NextFunction) => {
	const token = parseCookies(req)[COOKIE];
	if (!token) {
		res.status(401).json({ error: "Not authenticated" });
		return;
	}
	const session = await getSession(token).catch(() => null);
	if (!session) {
		res.status(401).json({ error: "Session expired" });
		return;
	}
	req.sess = session;
	next();
};

/** Bot-Besitzer (eigener Channel) oder Administrator (sb-v2: Tabelle admins) */
export const isAdminLogin = async (login: string) => {
	const twitch = sb.Platform.getAsserted("twitch");
	if (login.toLowerCase() === twitch.selfName) {
		return true;
	}
	const user = await sb.User.get(login.toLowerCase());
	return Boolean(user && (await user.getDataProperty("administrator")) === true);
};

export const requireAdmin = async (req: SessionRequest, res: Response, next: NextFunction) => {
	if (!req.sess) {
		res.status(401).json({ error: "Not authenticated" });
		return;
	}
	if (!await isAdminLogin(req.sess.channel)) {
		res.status(403).json({ error: "Admin only" });
		return;
	}
	next();
};
