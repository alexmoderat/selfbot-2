import { getMessageDomains } from "../utils/text-analysis.ts";
import { matchDomains } from "../utils/spam-domains.ts";

/**
 * Spam-Domains aus versteckten Links (alexmoderat, 10.11.2026: "eigenes System dafuer bauen, koennen ja nicht staendig neue
 * banphrases adden"). Bannt der Banphrasen-Filter einen versteckten Link ("d o v i e .tv"), landet die Domain hier, damit sie
 * auch offen geschrieben ("dovie.tv") greift. Liste im Dashboard (Admin -> Spam Domains), dort entfernbar. Aus dem Live-Bot.
 */
const RELOAD_INTERVAL = 60_000;

let domains = new Set<string>();
let reloadTimer: NodeJS.Timeout | null = null;

const loadData = async () => {
	const rows = await core.Query.getRecordset<string[]>(rs => rs.select("Domain").from("selfbot2_data", "Spam_Domain").flat("Domain"));
	domains = new Set(rows);
};

export const initialize = async () => {
	await loadData();
	reloadTimer ??= setInterval(() => {
		loadData().catch((e: unknown) => console.warn("[spam-domains] Neuladen fehlgeschlagen", e));
	}, RELOAD_INTERVAL);
	reloadTimer.unref();
};

/** Bekannte Spam-Domain in der Nachricht, sonst null */
export const findInMessage = (text: string) => (domains.size === 0) ? null : matchDomains(getMessageDomains(text), domains);

export const recordHit = (domain: string) => {
	void core.Query.raw(`UPDATE selfbot2_data.Spam_Domain SET Hits = Hits + 1, Last_Hit = NOW(3) WHERE Domain = '${core.Query.escapeString(domain)}'`).catch(() => {});
};

export type SpamDomainSource = { learnedBy?: string | null; sourceChannel?: string | null; sourceUser?: string | null; sourceMessage?: string | null; };

/** Domain eintragen; true = neu */
export const addDomain = async (domain: string, source: SpamDomainSource = {}) => {
	const escape = (value: string | null | undefined) => (value) ? `'${core.Query.escapeString(value)}'` : "NULL";
	const result = await core.Query.raw(`
		INSERT IGNORE INTO selfbot2_data.Spam_Domain (Domain, Learned_By, Source_Channel, Source_User, Source_Message)
		VALUES (${escape(domain)}, ${escape(source.learnedBy)}, ${escape(source.sourceChannel)}, ${escape(source.sourceUser)}, ${escape(source.sourceMessage?.slice(0, 500))})
	`) as { affectedRows?: number; };
	domains.add(domain);
	return (result.affectedRows ?? 0) > 0;
};

export type SpamDomainRow = { Domain: string; Learned_By: string | null; Source_Channel: string | null; Source_User: string | null; Source_Message: string | null; Created: Date; Hits: number; Last_Hit: Date | null; };

export const list = async () => await core.Query.raw("SELECT Domain, Learned_By, Source_Channel, Source_User, Source_Message, Created, Hits, Last_Hit FROM selfbot2_data.Spam_Domain ORDER BY Created DESC") as SpamDomainRow[];

export const remove = async (domain: string) => {
	const name = String(domain).toLowerCase().trim();
	await core.Query.raw(`DELETE FROM selfbot2_data.Spam_Domain WHERE Domain = '${core.Query.escapeString(name)}'`);
	domains.delete(name);
};
