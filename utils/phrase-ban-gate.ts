import { accountAgeDays } from "./twitch-lists.ts";

/**
 * Banphrase-Treffer bannen nur noch, wenn der Account einen komischen Namen hat UND juenger als 7 Tage ist; sonst keine
 * Aktion (kein Ban, kein Loeschen, kein Ablehnen). alexmoderat, 15.11.2026: Reksua10 (Konto seit 2024) zitierte einen
 * Spam-Satz im Spass, zweiter Fehlalarm - "nur die komische namen haben und nur juenger als 7d sind ban, aeltere bleibt".
 * Aus dem Live-Bot (util/phrase-ban-gate.js).
 */
export const MAX_BAN_AGE_DAYS = 7;

/**
 * "Komischer" Name = wie ein generierter/zufaelliger Spam-Name: lang (ab 10 Zeichen), mehrere Ziffern oder eine Ziffer
 * mitten im Namen ("needymanagementc0ph", "ghostshaman3767", "luckychateauqjy032"). Kurze, normale Namen nicht.
 */
export const isWeirdName = (login: string | null | undefined) => {
	const name = String(login ?? "").toLowerCase();
	return name.length >= 10 || /\d{2,}/.test(name) || /[a-z]\d[a-z]/.test(name);
};

/**
 * Generierter Bot-Name: sehr lang (ab 18 Zeichen), nur Kleinbuchstaben und Ziffern, kein Unterstrich ("vindictiveordinanceomvs",
 * "angelicbacklogpkdh4": mehrere Woerter plus Zufallsende). Solche Konten werden in Chargen angelegt und sind nach wenigen Wochen
 * noch Bots, deshalb ohne Altersgrenze (alexmoderat, 16.11.2026: "mach variante 3").
 */
export const isGeneratedBotName = (login: string | null | undefined) => /^[a-z][a-z0-9]{17,}$/.test(String(login ?? "").toLowerCase());

/**
 * Viewbot-/Seller-Phrase (Grund "Viewbot Service(s)"/"seller bot" oder Phrase im sellerbot-Preset): immer bannen, ohne Namens-
 * und Altersregel (Mods/VIPs/Subs/Broadcaster sind schon vorher ausgenommen). alexmoderat, 19.11.2026: "ja, ohne Altersgrenze".
 * Bewusst in Kauf genommen: wer so einen Satz im Spass zitiert, wird wieder gebannt.
 */
const VIEWBOT_REASON = /^(viewbot services?|seller ?bot)$/i;
export const isViewbotPhrase = (matched: { Reason?: string | null; Preset?: number | null; } | null | undefined, sellerPresetId: number | null = null) => (
	Boolean(matched) && (VIEWBOT_REASON.test(String(matched?.Reason ?? "").trim()) || (sellerPresetId !== null && matched?.Preset === sellerPresetId))
);

/** age = { ageDays } oder null (Alter unbekannt: Name allein entscheidet, wie bisher bannen); viewbot = Viewbot-Phrase */
export const shouldBanPhraseHit = (login: string, age: { ageDays: number; } | null, viewbot = false) => {
	if (isGeneratedBotName(login) || viewbot) {
		return true;
	}
	else if (!isWeirdName(login)) {
		return false;
	}

	return !age || !Number.isFinite(age.ageDays) || age.ageDays < MAX_BAN_AGE_DAYS;
};

/** Fuer die Module: Alter holen und entscheiden */
export const mayBanPhraseHit = async (login: string, userId: string, matched: { Reason?: string | null; Preset?: number | null; } | null = null, sellerPresetId: number | null = null) => {
	const viewbot = isViewbotPhrase(matched, sellerPresetId);
	if (viewbot || isGeneratedBotName(login)) {
		return true;
	}

	return shouldBanPhraseHit(login, await accountAgeDays(userId, { byId: true }), viewbot);
};
