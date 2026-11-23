import { readFileSync } from "node:fs";

// Zugriff auf den eigenen Chat-Logger justlog (127.0.0.1:8025, Admin-API), aus sb-v2s v2/utils/justlog.ts.

export const JUSTLOG_CONFIG = process.env.JUSTLOG_CONFIG || "/root/justlog/config.json";
export const JUSTLOG_URL = process.env.JUSTLOG_URL || "http://127.0.0.1:8025";

export type JustlogChannel = { userID: string; name: string; };

export const readAdminKey = (): string | null => {
	try {
		const config = JSON.parse(readFileSync(JUSTLOG_CONFIG, "utf8")) as { adminAPIKey?: string; };
		return config.adminAPIKey || null;
	}
	catch {
		return null;
	}
};

/** User-IDs, die in justlogs config.json stehen */
export const configuredChannelIds = (): Set<string> | null => {
	try {
		const config = JSON.parse(readFileSync(JUSTLOG_CONFIG, "utf8")) as { channels?: string[]; };
		return new Set(config.channels ?? []);
	}
	catch {
		return null;
	}
};

/** Channels, die der Logger gerade fuehrt */
export const currentChannels = async (): Promise<JustlogChannel[]> => {
	const response = await core.Got.get("Global")<{ channels?: JustlogChannel[]; }>({
		url: `${JUSTLOG_URL}/channels`,
		timeout: { request: 15_000 }
	});

	if (!response.ok) {
		throw new Error(`justlog /channels: ${response.statusCode}`);
	}

	return response.body.channels ?? [];
};

/** Logins zu User-IDs, je 100 gebuendelt; nicht auffindbare fallen still raus */
export const resolveIds = async (logins: readonly string[]): Promise<string[]> => {
	const ids: string[] = [];
	for (let i = 0; i < logins.length; i += 100) {
		const response = await core.Got.get("Helix")<{ data: { id: string; }[]; }>({
			url: "users",
			searchParams: new URLSearchParams(logins.slice(i, i + 100).map(login => ["login", login]))
		});

		ids.push(...(response.body.data ?? []).map(u => u.id));
	}

	return ids;
};

export const callAdmin = async (method: "POST" | "DELETE", ids: readonly string[], key: string) => {
	const response = await core.Got.get("Global")({
		method,
		url: `${JUSTLOG_URL}/admin/channels`,
		headers: { "X-Api-Key": key },
		json: { channels: ids },
		responseType: "text",
		timeout: { request: 30_000 }
	});

	if (!response.ok) {
		throw new Error(`justlog admin ${method}: ${response.statusCode}`);
	}
};

export const getExtras = async () => await core.Query.getRecordset<string[]>(rs => rs
	.select("Channel_Name")
	.from("selfbot2_data", "Justlog_Extra")
	.orderBy("Channel_Name ASC")
	.flat("Channel_Name")
);

export const addExtra = async (channel: string) => {
	await core.Query.raw(`INSERT IGNORE INTO selfbot2_data.Justlog_Extra (Channel_Name) VALUES ('${core.Query.escapeString(channel)}')`);
};

/** true, wenn es einen Eintrag gab */
export const removeExtra = async (channel: string) => {
	const result = await core.Query.raw(`DELETE FROM selfbot2_data.Justlog_Extra WHERE Channel_Name = '${core.Query.escapeString(channel)}'`) as { affectedRows?: number; };
	return Number(result.affectedRows ?? 0) > 0;
};
