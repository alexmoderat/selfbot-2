// Globale Beobachtungsliste (Tabelle Watch_Alert), aus sb-v2s v2/singletons/watch-alerts.ts: Accounts, bei denen der
// Bot jede Nachricht in einem seiner Channels im Mod-Log meldet (Modul watched-user-notice). Getrennt von der
// Pro-Channel-Watchlist (!watchlist), die nur ein Merkzettel ist. Zuordnung ueber die User-ID (ueberlebt
// Umbenennungen), sonst ueber den Login. Alle 30 s nachladen, falls jemand direkt in der DB eintraegt.

export type WatchEntry = { login: string; userId: string | null; reason: string | null; addedBy: string | null; };
type Row = { Login: string; User_ID: string | null; Reason: string | null; Added_By: string | null; };

let byId = new Map<string, WatchEntry>();
let byLogin = new Map<string, WatchEntry>();
let ready: Promise<void> | null = null;
let timer: NodeJS.Timeout | null = null;

const load = async () => {
	const rows = await core.Query.getRecordset<Row[]>(rs => rs
		.select("Login", "User_ID", "Reason", "Added_By")
		.from("selfbot2_data", "Watch_Alert")
		.orderBy("Added ASC")
	);

	const entries = rows.map(i => ({ login: i.Login, userId: i.User_ID, reason: i.Reason, addedBy: i.Added_By }));
	byId = new Map(entries.filter(i => i.userId).map(i => [i.userId as string, i]));
	byLogin = new Map(entries.map(i => [i.login, i]));
};

export const init = (): Promise<void> => {
	ready ??= (async () => {
		await load();
		timer = setInterval(() => void load().catch(() => {}), 30_000);
		timer.unref();
	})().catch((e: unknown) => {
		ready = null;
		throw e;
	});

	return ready;
};

/** Eintrag zu einer Nachricht (ID hat Vorrang vor dem Login) */
export const find = (userId: string | null | undefined, login: string): WatchEntry | undefined => (
	((userId) ? byId.get(userId) : undefined) ?? byLogin.get(login.toLowerCase())
);

export const add = async (loginRaw: string, userId: string | null, reason: string | null, addedBy: string | null) => {
	await init();
	const login = loginRaw.toLowerCase();
	const row = await core.Query.getRow("selfbot2_data", "Watch_Alert");
	await row.load(login, true);
	if (!row.loaded) {
		row.setValues({ Login: login });
	}

	row.setValues({ User_ID: userId, Reason: reason, Added_By: addedBy });
	await row.save({ skipLoad: true });
	await load();
	return byLogin.get(login) as WatchEntry;
};

/** Entfernt per Login oder User-ID; true, wenn es einen Eintrag gab */
export const remove = async (loginOrId: string): Promise<boolean> => {
	await init();
	const key = loginOrId.toLowerCase();
	const existed = Boolean(byLogin.get(key) ?? byId.get(key));
	await core.Query.getRecordDeleter(rd => rd
		.delete()
		.from("selfbot2_data", "Watch_Alert")
		.where("Login = %s OR User_ID = %s", key, key)
	);

	await load();
	return existed;
};

export const list = async (): Promise<WatchEntry[]> => {
	await init();
	return [...byLogin.values()];
};

/** Nur fuer Tests */
export const _reset = () => {
	byId = new Map();
	byLogin = new Map();
	ready = null;
	if (timer) {
		clearInterval(timer);
	}
	timer = null;
};
