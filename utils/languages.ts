// Sprachen fuer translate, aus sb-v2s v2/utils/languages.ts
/**
 * Sprachen von Google Translate: [ISO-639-1/Google-Code, englischer Name, weitere Namen/Codes].
 * ninou2, 03.10.2026: "sb translate to:ar" / "to:ara" / "to:arabic" — alle Schreibweisen
 * sollen gehen ("we get all the prefix other languages").
 */
const LANGUAGES: Array<[string, string, ...string[]]> = [
	["af", "afrikaans", "afr"], ["sq", "albanian", "sqi", "alb"], ["am", "amharic", "amh"],
	["ar", "arabic", "ara"], ["hy", "armenian", "hye", "arm"], ["az", "azerbaijani", "aze"],
	["eu", "basque", "eus", "baq"], ["be", "belarusian", "bel"], ["bn", "bengali", "ben"],
	["bs", "bosnian", "bos"], ["bg", "bulgarian", "bul"], ["ca", "catalan", "cat"],
	["ceb", "cebuano"], ["zh-cn", "chinese", "chi", "zho", "zh", "mandarin", "simplified"],
	["zh-tw", "traditional", "taiwanese"], ["co", "corsican", "cos"], ["hr", "croatian", "hrv"],
	["cs", "czech", "ces", "cze"], ["da", "danish", "dan"], ["nl", "dutch", "nld", "dut", "nederlands"],
	["en", "english", "eng"], ["eo", "esperanto", "epo"], ["et", "estonian", "est"],
	["fi", "finnish", "fin"], ["fr", "french", "fra", "fre", "francais", "français"],
	["fy", "frisian", "fry"], ["gl", "galician", "glg"], ["ka", "georgian", "kat", "geo"],
	["de", "german", "deu", "ger", "deutsch"], ["el", "greek", "ell", "gre"], ["gu", "gujarati", "guj"],
	["ht", "haitian", "hat"], ["ha", "hausa", "hau"], ["haw", "hawaiian"], ["he", "hebrew", "heb", "iw"],
	["hi", "hindi", "hin"], ["hmn", "hmong"], ["hu", "hungarian", "hun"], ["is", "icelandic", "isl", "ice"],
	["ig", "igbo", "ibo"], ["id", "indonesian", "ind"], ["ga", "irish", "gle"], ["it", "italian", "ita", "italiano"],
	["ja", "japanese", "jpn", "jap"], ["jv", "javanese", "jav", "jw"], ["kn", "kannada", "kan"],
	["kk", "kazakh", "kaz"], ["km", "khmer"], ["rw", "kinyarwanda", "kin"], ["ko", "korean", "kor"],
	["ku", "kurdish", "kur"], ["ky", "kyrgyz", "kir"], ["lo", "lao"], ["la", "latin", "lat"],
	["lv", "latvian", "lav"], ["lt", "lithuanian", "lit"], ["lb", "luxembourgish", "ltz"],
	["mk", "macedonian", "mkd", "mac"], ["mg", "malagasy", "mlg"], ["ms", "malay", "msa", "may"],
	["ml", "malayalam", "mal"], ["mt", "maltese", "mlt"], ["mi", "maori", "mri", "mao"],
	["mr", "marathi", "mar"], ["mn", "mongolian", "mon"], ["my", "burmese", "mya", "bur", "myanmar"],
	["ne", "nepali", "nep"], ["no", "norwegian", "nor", "nob", "nno"], ["ny", "chichewa", "nya"],
	["or", "odia", "ori", "oriya"], ["ps", "pashto", "pus"], ["fa", "persian", "fas", "per", "farsi"],
	["pl", "polish", "pol"], ["pt", "portuguese", "por"], ["pa", "punjabi", "pan"], ["ro", "romanian", "ron", "rum"],
	["ru", "russian", "rus"], ["sm", "samoan", "smo"], ["gd", "gaelic", "gla"], ["sr", "serbian", "srp"],
	["st", "sesotho", "sot"], ["sn", "shona", "sna"], ["sd", "sindhi", "snd"], ["si", "sinhala", "sin"],
	["sk", "slovak", "slk", "slo"], ["sl", "slovenian", "slv"], ["so", "somali", "som"],
	["es", "spanish", "spa", "esp", "espanol", "español"], ["su", "sundanese", "sun"], ["sw", "swahili", "swa"],
	["sv", "swedish", "swe"], ["tl", "filipino", "tgl", "tagalog"], ["tg", "tajik", "tgk"], ["ta", "tamil", "tam"],
	["tt", "tatar", "tat"], ["te", "telugu", "tel"], ["th", "thai", "tha"], ["tr", "turkish", "tur"],
	["tk", "turkmen", "tuk"], ["uk", "ukrainian", "ukr"], ["ur", "urdu", "urd"], ["ug", "uyghur", "uig"],
	["uz", "uzbek", "uzb"], ["vi", "vietnamese", "vie"], ["cy", "welsh", "cym", "wel"], ["xh", "xhosa", "xho"],
	["yi", "yiddish", "yid"], ["yo", "yoruba", "yor"], ["zu", "zulu", "zul"],
];

const LOOKUP = new Map<string, string>();
for (const [code, ...names] of LANGUAGES) {
	LOOKUP.set(code, code);
	for (const n of names) if (!LOOKUP.has(n)) LOOKUP.set(n, code);
}

/** Sprachname, 2-/3-Buchstaben-Code oder Google-Code (zh-cn, zh-tw) -> Google-Code, sonst null. */
export function resolveLanguage(input: string): string | null {
	const key = String(input).trim().toLowerCase();
	if (!key) return null;
	return LOOKUP.get(key) ?? null;
}
