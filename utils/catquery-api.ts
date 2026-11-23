// Client fuer die oeffentlichen (auth-freien) Endpoints von CatQuery (https://docs.catquery.com/api/), aus sb-v2s
// src/services/catquery-api.ts. Drittanbieter - alle Fehler werden abgefangen und als null/leer zurueckgegeben.

const BASE_URL = "https://api.catquery.com";
const TIMEOUT = 5000;

export type CatqueryName = { id: string; user_id: string; name: string; first_timestamp: string; last_timestamp: string; };
export type MonitoredStatus = { monitored: boolean; reason: string | null; };

const get = async <T>(path: string, login: string): Promise<T | null> => {
	const response = await core.Got.get("Global")<T>({
		url: `${BASE_URL}${path}`,
		searchParams: { name: login },
		timeout: { request: TIMEOUT },
		throwHttpErrors: false
	}).catch(() => null);

	return (response?.ok) ? response.body : null;
};

/** Bekannte fruehere Usernamen eines Accounts; leer bei Fehler oder ohne Daten */
export const getKnownNames = async (login: string): Promise<CatqueryName[]> => {
	const body = await get<{ names?: CatqueryName[]; }>("/user/names", login);
	return (Array.isArray(body?.names)) ? body.names : [];
};

/** Ob CatQuery den Account als verdaechtig fuehrt (bekannter Scammer/Bot); null bei Fehler */
export const getMonitoredStatus = async (login: string): Promise<MonitoredStatus | null> => {
	const body = await get<{ monitored?: boolean; reason?: string | null; }>("/user/monitored", login);
	if (!body || typeof body !== "object") {
		return null;
	}

	return { monitored: Boolean(body.monitored), reason: body.reason ?? null };
};
