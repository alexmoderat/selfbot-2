import { randomUUID } from "node:crypto";
import { SupiDate, SupiError } from "supi-core";

// Moderations-Banphrases (Chatter, die eine Phrase schreiben, werden gebannt/getimeoutet) aus sb-v2
// (v2/singletons/banphrases.ts + banphrases-maria.ts + Presets). Eine Tabelle Moderation_Phrase mit drei Ebenen:
// global (Channel und Preset NULL), Channel, Preset (gilt dort, wo das Preset aktiviert ist).
// Alles im Speicher; nach jeder Aenderung neu geladen, zusaetzlich jede Minute (fuer spaetere Dashboard-Schreibwege).

export type ModerationPhrase = {
	ID: number;
	UUID: string;
	Channel: number | null;
	Preset: number | null;
	Name: string | null;
	Phrase: string;
	Reason: string;
	Duration: number | null;
	Is_Regex: boolean;
	Regex_Flags: string;
	Ignore_VIP: boolean;
	Ignore_Sub: boolean;
	Escalate: boolean;
	/** Wie bei den Bots von fookstee/drapsnatt: aus- und einschaltbar, nur online/offline, nur bei Titel-Stichwort */
	Active: boolean;
	Online: boolean;
	Offline: boolean;
	Title_Keywords: string[];
	/** Wiederholungstaeter: Dauer * Multiplier^(Treffer-1), gedeckelt (config values.moderation) */
	Incremental: boolean;
	Multiplier: number;
	/** true = nie eine Chat-Ansage fuer diese Phrase */
	Silent: boolean;
	Trigger_Count: number;
	Added_By: string | null;
	Created: SupiDate;
};

export type ModerationPreset = {
	ID: number;
	Name: string;
	Description: string | null;
	Auto_Enable: boolean;
	Created_By: string | null;
	Created: SupiDate;
};

export type PhraseChanges = {
	phrase?: string;
	isRegex?: boolean;
	regexFlags?: string;
	name?: string;
	/** null = dauerhaft (length:-1) */
	duration?: number | null;
	ignoreVip?: boolean;
	ignoreSub?: boolean;
	escalate?: boolean;
	active?: boolean;
	online?: boolean;
	offline?: boolean;
	titleKeywords?: string[];
	incremental?: boolean;
	multiplier?: number;
	silent?: boolean;
};

export type EditResult =
	| { ok: true; uuid: string; }
	| { ok: false; reason: "notfound" | "ambiguous" | "duplicate"; };

const RELOAD_INTERVAL = 60_000;

let phrases: ModerationPhrase[] = [];
let presets: ModerationPreset[] = [];
/** Channel-ID -> aktive Preset-IDs */
let presetChannels = new Map<number, Set<number>>();
let loaded = false;
let reloadTimer: NodeJS.Timeout | null = null;

/* ---------- Abgleich (reine Funktionen) ---------- */

type MatchablePhrase = Pick<ModerationPhrase, "Phrase" | "Is_Regex" | "Regex_Flags">;

// Kompilierte Muster je Phrase (wie pajbots refresh_operator) - vorher entstand pro Nachricht und Phrase eine neue
// RegExp. Wird bei jedem loadData() geleert, damit geloeschte Phrasen nicht liegen bleiben. null = defekte Regex.
const compiled = new Map<string, RegExp | null>();

const compile = (phrase: MatchablePhrase): RegExp | null => {
	const key = `${(phrase.Is_Regex) ? "r" : "w"}\0${phrase.Regex_Flags}\0${phrase.Phrase}`;
	const cached = compiled.get(key);
	if (cached !== undefined) {
		return cached;
	}

	let regex: RegExp | null;
	try {
		if (phrase.Is_Regex) {
			// g/y machen test() an einer wiederverwendeten RegExp zustandsbehaftet (lastIndex) - jeder zweite Treffer fiele aus
			regex = new RegExp(phrase.Phrase, (phrase.Regex_Flags || "i").replace(/[gy]/g, ""));
		}
		else {
			const escaped = phrase.Phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			// \b haengt an \w ([A-Za-z0-9_]) - bei kyrillischen Phrasen matcht es nie (Vorfall #ytposidonyt,
			// 22.08.2026: "соси" trotz Eintrag nicht erkannt). \p{L}/\p{N} decken jedes Skript ab.
			regex = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u");
		}
	}
	catch {
		regex = null; // defekte Regex in der DB darf nichts umwerfen
	}

	compiled.set(key, regex);
	return regex;
};

/** Eine Phrase gegen eine (bereits deobfuskierte, kleingeschriebene) Nachricht pruefen */
export const matches = (message: string, phrase: MatchablePhrase) => compile(phrase)?.test(message) ?? false;

/**
 * Wie hart eine Phrase straft (pajbots greater_than): permanent schlaegt jeden Timeout, sonst die laengere Dauer.
 * Eskalierende Phrasen zaehlen mit ihrer zweiten Stufe (Timeout, Standard 60 s) - der erste Treffer straft gar nicht.
 */
export const severity = (phrase: Pick<ModerationPhrase, "Duration" | "Escalate">) => {
	if (phrase.Escalate) {
		return phrase.Duration ?? 60;
	}

	return phrase.Duration ?? Number.POSITIVE_INFINITY;
};

/** Von mehreren Treffern den haertesten; bei Gleichstand der erste (Reihenfolge global -> Channel -> Preset) */
export const pickHarshest = <T extends Pick<ModerationPhrase, "Duration" | "Escalate">>(hits: readonly T[]): T | null => {
	let best: T | null = null;
	for (const hit of hits) {
		if (!best || severity(hit) > severity(best)) {
			best = hit;
		}
	}

	return best;
};

/** UUID oder UUID-Anfang (mind. 8 Hex-Zeichen) aus Benutzereingabe, sonst null (aus sb-v2) */
export const uuidPrefix = (input: unknown): string | null => {
	const s = String(input ?? "").trim().toLowerCase();
	if (s.length < 8 || s.length > 36 || !/^[0-9a-f-]+$/.test(s) || s.endsWith("-")) {
		return null;
	}

	for (let i = 0; i < s.length; i++) {
		if ((s[i] === "-") !== [8, 13, 18, 23].includes(i)) {
			return null;
		}
	}

	return s;
};

/** Suche in der Reihenfolge der Eindeutigkeit: UUID(-Anfang), Name, Wortlaut (aus sb-v2 lookupConditions) */
export const findByKey = (list: readonly ModerationPhrase[], key: string): ModerationPhrase[] => {
	const prefix = uuidPrefix(key);
	const lower = key.toLowerCase();
	const lookups: ((i: ModerationPhrase) => boolean)[] = [];
	if (prefix) {
		lookups.push(i => i.UUID.startsWith(prefix));
	}
	// Grund zuletzt: Dashboard-Phrasen haben oft nur Reason, keinen Name (delbp suchte frueher danach)
	lookups.push(
		i => i.Name?.toLowerCase() === lower,
		i => i.Phrase.toLowerCase() === lower,
		i => i.Reason !== "" && i.Reason.toLowerCase() === lower
	);

	for (const lookup of lookups) {
		const hits = list.filter(lookup);
		if (hits.length > 0) {
			return hits;
		}
	}

	return [];
};

/** Title_Keywords aus der DB (JSON-Text) -> Liste, kaputte Werte ergeben eine leere Liste */
export const parseKeywords = (raw: unknown): string[] => {
	if (Array.isArray(raw)) {
		return raw.map(String).filter(Boolean);
	}
	else if (typeof raw !== "string" || raw === "") {
		return [];
	}

	try {
		const parsed: unknown = JSON.parse(raw);
		return (Array.isArray(parsed)) ? parsed.map(String).filter(Boolean) : [];
	}
	catch {
		return [];
	}
};

export type StreamState = { online: boolean; title: string | null; };

/**
 * Gilt die Phrase im aktuellen Stream-Zustand? Online/Offline-Schalter, dazu Titel-Stichworte: sind welche gesetzt,
 * greift die Phrase nur live und nur, wenn der Titel eines davon enthaelt (offline ignoriert die Stichworte).
 */
export const appliesToState = (phrase: Pick<ModerationPhrase, "Active" | "Online" | "Offline" | "Title_Keywords">, state: StreamState | null): boolean => {
	if (!phrase.Active) {
		return false;
	}
	else if (!state) {
		return true;
	}
	else if (state.online ? !phrase.Online : !phrase.Offline) {
		return false;
	}
	else if (state.online && phrase.Title_Keywords.length > 0) {
		const title = (state.title ?? "").toLowerCase();
		return phrase.Title_Keywords.some(i => title.includes(i.toLowerCase()));
	}

	return true;
};

/**
 * Dauer fuer den n-ten Treffer einer inkrementellen Phrase (innerhalb der Wiederholungsfrist): base * multiplier^(n-1),
 * auf ganze Sekunden gerundet und bei maxDuration gedeckelt. base null = dauerhafter Ban bleibt dauerhaft.
 */
export const incrementalDuration = (base: number | null, multiplier: number, count: number, maxDuration: number): number | null => {
	if (base === null) {
		return null;
	}

	const raw = Math.round(base * (Math.max(multiplier, 1) ** Math.max(count - 1, 0)));
	return Math.min(Math.max(raw, 1), maxDuration);
};

/* ---------- Laden ---------- */

export const loadData = async () => {
	const [phraseRows, presetRows, presetChannelRows] = await Promise.all([
		core.Query.getRecordset<ModerationPhrase[]>(rs => rs.select("*").from("selfbot2_data", "Moderation_Phrase").orderBy("ID ASC")),
		core.Query.getRecordset<ModerationPreset[]>(rs => rs.select("*").from("selfbot2_data", "Moderation_Preset").orderBy("Name ASC")),
		core.Query.getRecordset<{ Preset: number; Channel: number; }[]>(rs => rs.select("Preset", "Channel").from("selfbot2_data", "Moderation_Preset_Channel"))
	]);

	phrases = phraseRows.map(i => ({
		...i,
		Is_Regex: Boolean(i.Is_Regex),
		Ignore_VIP: Boolean(i.Ignore_VIP),
		Ignore_Sub: Boolean(i.Ignore_Sub),
		Escalate: Boolean(i.Escalate),
		Active: Boolean(i.Active),
		Online: Boolean(i.Online),
		Offline: Boolean(i.Offline),
		Title_Keywords: parseKeywords((i as { Title_Keywords: unknown; }).Title_Keywords),
		Incremental: Boolean(i.Incremental),
		Multiplier: Number(i.Multiplier),
		Silent: Boolean(i.Silent),
		Trigger_Count: Number(i.Trigger_Count)
	}));
	presets = presetRows.map(i => ({ ...i, Auto_Enable: Boolean(i.Auto_Enable) }));

	const map = new Map<number, Set<number>>();
	for (const row of presetChannelRows) {
		let set = map.get(row.Channel);
		if (!set) {
			set = new Set();
			map.set(row.Channel, set);
		}
		set.add(row.Preset);
	}
	presetChannels = map;
	compiled.clear();
	loaded = true;
};

export const initialize = async () => {
	await loadData();
	reloadTimer ??= setInterval(() => {
		loadData().catch((e: unknown) => console.warn("[moderation-phrases] Neuladen fehlgeschlagen", e));
	}, RELOAD_INTERVAL);
	reloadTimer.unref();
};

const reload = async () => {
	await loadData();
};

/* ---------- Abfragen ---------- */

export const getGlobal = () => phrases.filter(i => i.Channel === null && i.Preset === null);
export const getChannelPhrases = (channelId: number) => phrases.filter(i => i.Channel === channelId);
export const getPresetPhrases = (presetId: number) => phrases.filter(i => i.Preset === presetId);
export const getPresets = () => presets;
export const getPreset = (name: string) => presets.find(i => i.Name === name.toLowerCase()) ?? null;
export const getChannelPresets = (channelId: number) => presets.filter(i => presetChannels.get(channelId)?.has(i.ID));
export const getPresetChannelIds = (presetId: number) => [...presetChannels.entries()].filter(([, set]) => set.has(presetId)).map(([channel]) => channel);

/** Gibt es fuer den Channel Phrasen mit Titel-Stichworten? (dann lohnt sich der Titel-Abruf) */
export const hasTitleKeywords = (channelId: number) => {
	const activePresets = presetChannels.get(channelId) ?? new Set<number>();
	return phrases.some(i => i.Active && i.Title_Keywords.length > 0 && (i.Preset === null ? (i.Channel === null || i.Channel === channelId) : activePresets.has(i.Preset)));
};

export type MatchRoles = { isVip?: boolean; isSubscriber?: boolean; };

/**
 * Haerteste passende Phrase aus global, Channel und aktiven Presets (pajbots check_message). Vorher gewann der erste
 * Treffer - eine globale 60-s-Phrase schlug so einen Channel-Perma-Ban in derselben Nachricht.
 * Mit roles fallen Phrasen weg, gegen die der Chatter immun ist (VIP/Sub), statt dass die ganze Nachricht durchgeht.
 */
export const findMatch = (channelId: number, message: string, roles: MatchRoles = {}, state: StreamState | null = null): ModerationPhrase | null => {
	if (!loaded) {
		return null;
	}

	const activePresets = presetChannels.get(channelId) ?? new Set<number>();
	const hits = phrases.filter(i => (
		(i.Preset === null ? (i.Channel === null || i.Channel === channelId) : activePresets.has(i.Preset))
		&& !(i.Ignore_VIP && roles.isVip)
		&& !(i.Ignore_Sub && roles.isSubscriber)
		&& appliesToState(i, state)
		&& matches(message, i)
	));

	// Reihenfolge global -> Channel -> Preset fuer den Gleichstand in pickHarshest
	const tier = (i: ModerationPhrase) => (i.Preset !== null) ? 2 : (i.Channel !== null) ? 1 : 0;
	hits.sort((a, b) => tier(a) - tier(b));

	return pickHarshest(hits);
};

// Treffer seit dem Start (fuer "moderation" im eval, wie pajbots banphrasesTriggered)
let hitsSinceStart = 0;

/** Jeder Treffer landet im Protokoll (fuer !bpstats), auch Channel- und Preset-Phrasen */
export const recordHit = (phrase: ModerationPhrase, channelId: number | null) => {
	hitsSinceStart++;
	phrase.Trigger_Count++;
	void (async () => {
		await core.Query.raw(`UPDATE selfbot2_data.Moderation_Phrase SET Trigger_Count = Trigger_Count + 1 WHERE ID = ${Number(phrase.ID)}`);
		const row = await core.Query.getRow("selfbot2_data", "Moderation_Phrase_Hit");
		row.setValues({ Phrase: phrase.ID, Phrase_Text: phrase.Phrase, Channel: channelId, Hit: new SupiDate() });
		await row.save({ skipLoad: true });
	})().catch((e: unknown) => console.warn("[moderation-phrases] Treffer-Protokoll fehlgeschlagen", e));
};

/* ---------- Aendern ---------- */

type AddData = {
	phrase: string;
	isRegex?: boolean;
	regexFlags?: string;
	name?: string | null;
	reason?: string | null;
	duration?: number | null;
	ignoreVip?: boolean;
	ignoreSub?: boolean;
	escalate?: boolean;
	active?: boolean;
	online?: boolean;
	offline?: boolean;
	titleKeywords?: string[];
	incremental?: boolean;
	multiplier?: number;
	silent?: boolean;
	addedBy?: string | null;
};

type Scope = { channel?: number | null; preset?: number | null; };

/**
 * Spalten fuer addPhrase. Neue Phrase: fehlende Felder bekommen Standardwerte. Vorhandene Phrase: nur angegebene
 * Felder aendern sich (pajbots banphrase.set) - vorher setzte ein zweites "caddbp chan foo" ohne length: die
 * Dauer auf null und machte aus einem Timeout still einen Perma-Ban, dazu Regex/VIP/Sub/Escalate zurueck.
 */
type Column = string | number | boolean | null;

export const phraseColumns = (data: Omit<AddData, "phrase" | "addedBy">, isNew: boolean): Record<string, Column> => {
	const given = <T>(value: T | undefined, fallback: T) => (value !== undefined) ? value : (isNew) ? fallback : undefined;
	// Grund faellt auf den Namen zurueck (wie bisher); undefined = nicht angegeben
	const reason = data.reason ?? data.name;
	const columns: Record<string, Column | undefined> = {
		Name: given(data.name, null),
		Reason: given((reason === undefined) ? undefined : (reason ?? ""), ""),
		Duration: given(data.duration, null),
		Is_Regex: given(data.isRegex, false),
		Regex_Flags: given(data.regexFlags, "i"),
		Ignore_VIP: given(data.ignoreVip, false),
		Ignore_Sub: given(data.ignoreSub, false),
		Escalate: given(data.escalate, false),
		Active: given(data.active, true),
		Online: given(data.online, true),
		Offline: given(data.offline, true),
		Title_Keywords: given((data.titleKeywords === undefined) ? undefined : JSON.stringify(data.titleKeywords), null),
		Incremental: given(data.incremental, false),
		Multiplier: given(data.multiplier, 1.5),
		Silent: given(data.silent, false)
	};

	return Object.fromEntries(Object.entries(columns).filter((entry): entry is [string, Column] => entry[1] !== undefined));
};

/** Neue Phrase; existiert der Wortlaut in derselben Ebene schon, werden nur die angegebenen Felder geaendert */
export const addPhrase = async (scope: Scope, data: AddData): Promise<string> => {
	if (scope.channel && scope.preset) {
		throw new SupiError({ message: "A phrase cannot belong to a channel and a preset at the same time" });
	}

	const channel = scope.channel ?? null;
	const preset = scope.preset ?? null;
	const existing = phrases.find(i => i.Channel === channel && i.Preset === preset && i.Phrase === data.phrase);

	const row = await core.Query.getRow("selfbot2_data", "Moderation_Phrase");
	if (existing) {
		await row.load(existing.ID);
	}
	else {
		row.setValues({ UUID: randomUUID(), Channel: channel, Preset: preset, Phrase: data.phrase, Added_By: data.addedBy ?? null });
	}

	const columns = phraseColumns(data, !existing);
	if (Object.keys(columns).length > 0) {
		row.setValues(columns);
	}
	if (!existing || Object.keys(columns).length > 0) {
		await row.save({ skipLoad: true });
		await reload();
	}

	return existing?.UUID ?? String(row.values.UUID);
};

/** Aendert eine Phrase; key = UUID(-Anfang), Name oder Wortlaut innerhalb der Ebene */
export const updatePhrase = async (list: readonly ModerationPhrase[], key: string, changes: PhraseChanges): Promise<EditResult> => {
	const hits = findByKey(list, key);
	if (hits.length === 0) {
		return { ok: false, reason: "notfound" };
	}
	else if (hits.length > 1) {
		return { ok: false, reason: "ambiguous" };
	}

	const target = hits[0];
	if (changes.phrase !== undefined && list.some(i => i.ID !== target.ID && i.Phrase === changes.phrase)) {
		return { ok: false, reason: "duplicate" };
	}

	const row = await core.Query.getRow("selfbot2_data", "Moderation_Phrase");
	await row.load(target.ID);
	if (changes.phrase !== undefined) {
		row.setValues({ Phrase: changes.phrase, Is_Regex: Boolean(changes.isRegex), Regex_Flags: changes.regexFlags ?? "i" });
	}
	if (changes.name !== undefined) {
		row.setValues({ Name: changes.name, Reason: changes.name });
	}
	if (changes.duration !== undefined) {
		row.setValues({ Duration: changes.duration });
	}
	if (changes.ignoreVip !== undefined) {
		row.setValues({ Ignore_VIP: changes.ignoreVip });
	}
	if (changes.ignoreSub !== undefined) {
		row.setValues({ Ignore_Sub: changes.ignoreSub });
	}
	if (changes.escalate !== undefined) {
		row.setValues({ Escalate: changes.escalate });
	}
	if (changes.active !== undefined) {
		row.setValues({ Active: changes.active });
	}
	if (changes.online !== undefined) {
		row.setValues({ Online: changes.online });
	}
	if (changes.offline !== undefined) {
		row.setValues({ Offline: changes.offline });
	}
	if (changes.titleKeywords !== undefined) {
		row.setValues({ Title_Keywords: JSON.stringify(changes.titleKeywords) });
	}
	if (changes.incremental !== undefined) {
		row.setValues({ Incremental: changes.incremental });
	}
	if (changes.multiplier !== undefined) {
		row.setValues({ Multiplier: changes.multiplier });
	}
	if (changes.silent !== undefined) {
		row.setValues({ Silent: changes.silent });
	}

	await row.save({ skipLoad: true });
	await reload();
	return { ok: true, uuid: target.UUID };
};

export const removePhrase = async (phrase: ModerationPhrase) => {
	await core.Query.getRecordDeleter(rd => rd.delete().from("selfbot2_data", "Moderation_Phrase").where("ID = %n", phrase.ID));
	await reload();
};

export const changedFields = (changes: PhraseChanges): string[] => {
	const out: string[] = [];
	if (changes.phrase !== undefined) out.push("trigger");
	if (changes.name !== undefined) out.push("name");
	if (changes.duration !== undefined) out.push("length");
	if (changes.ignoreVip !== undefined) out.push("ignorevip");
	if (changes.ignoreSub !== undefined) out.push("ignoresub");
	if (changes.escalate !== undefined) out.push("escalate");
	if (changes.active !== undefined) out.push("active");
	if (changes.online !== undefined) out.push("online");
	if (changes.offline !== undefined) out.push("offline");
	if (changes.titleKeywords !== undefined) out.push("keywords");
	if (changes.incremental !== undefined) out.push("incremental");
	if (changes.multiplier !== undefined) out.push("multiplier");
	if (changes.silent !== undefined) out.push("silent");
	return out;
};

/* ---------- Presets ---------- */

export const createPreset = async (name: string, description: string | null, createdBy: string) => {
	const row = await core.Query.getRow("selfbot2_data", "Moderation_Preset");
	row.setValues({ Name: name.toLowerCase(), Description: description, Created_By: createdBy });
	await row.save({ skipLoad: true });
	await reload();
};

export const deletePreset = async (preset: ModerationPreset) => {
	await core.Query.getRecordDeleter(rd => rd.delete().from("selfbot2_data", "Moderation_Preset").where("ID = %n", preset.ID));
	await reload();
};

export const setPresetAutoEnable = async (preset: ModerationPreset, value: boolean) => {
	await core.Query.getRecordUpdater(ru => ru.update("selfbot2_data", "Moderation_Preset").set("Auto_Enable", value).where("ID = %n", preset.ID));
	await reload();
};

export const enablePreset = async (preset: ModerationPreset, channelId: number, enabledBy: string) => {
	const row = await core.Query.getRow("selfbot2_data", "Moderation_Preset_Channel");
	await row.load({ Preset: preset.ID, Channel: channelId }, true);
	if (!row.loaded) {
		row.setValues({ Preset: preset.ID, Channel: channelId, Enabled_By: enabledBy });
		await row.save({ skipLoad: true });
	}

	await reload();
};

export const disablePreset = async (preset: ModerationPreset, channelId: number): Promise<boolean> => {
	const active = presetChannels.get(channelId)?.has(preset.ID) ?? false;
	await core.Query.getRecordDeleter(rd => rd
		.delete()
		.from("selfbot2_data", "Moderation_Preset_Channel")
		.where("Preset = %n", preset.ID)
		.where("Channel = %n", channelId)
	);
	await reload();
	return active;
};

/** Momentaufnahme des Phrasen-Speichers (fuer "moderation" im eval) */
export const getStats = () => ({
	banphrasesTriggered: hitsSinceStart,
	phrases: {
		global: getGlobal().length,
		channel: phrases.filter(i => i.Channel !== null).length,
		preset: phrases.filter(i => i.Preset !== null).length,
		regex: phrases.filter(i => i.Is_Regex).length
	},
	presets: presets.length,
	reloadInterval: RELOAD_INTERVAL
});

/** Trefferzahlen je Phrasen-Wortlaut aus dem Protokoll (fuer !bpstats) */
export const getHitStats = async () => {
	const rows = await core.Query.getRecordset<{ Phrase_Text: string; Hits: number; First_Hit: SupiDate; Last_Hit: SupiDate; }[]>(rs => rs
		.select("Phrase_Text", "COUNT(*) AS Hits", "MIN(Hit) AS First_Hit", "MAX(Hit) AS Last_Hit")
		.from("selfbot2_data", "Moderation_Phrase_Hit")
		.groupBy("Phrase_Text")
	);

	return rows.map(i => ({
		phrase: i.Phrase_Text,
		hits: Number(i.Hits),
		firstHit: new Date(i.First_Hit.valueOf()),
		lastHit: new Date(i.Last_Hit.valueOf())
	}));
};
