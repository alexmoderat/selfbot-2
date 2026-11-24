/**
 * Erkennung der Emote-Spam-Welle (alexmoderat, 15.11.2026: etwa 30 Tage alte Accounts mit generierten Namen posten Emote-Reihen,
 * der Channel wird viewgebottet). Alle drei Merkmale muessen zutreffen: nur Emotes (oder Shoutout-Text), junges Konto, generierter
 * Name. Reine Funktionen, ohne Netz testbar. Aus dem Live-Bot (util/emote-wave.js).
 */
export const MIN_EMOTES = 3;
export const MAX_AGE_DAYS = 60;

/** Namen wie "legal_rodina", "doubtful_dolli", "supremenanci14": nur Kleinbuchstaben, hoechstens ein Unterstrich, optional Zahl am Ende */
const GENERATED_NAME = /^[a-z]{3,}(_[a-z]{3,})?\d{0,4}$/;
export const isGeneratedName = (login: string | null | undefined) => {
	const name = String(login ?? "").toLowerCase();
	return name.length >= 8 && GENERATED_NAME.test(name);
};

/** Native Twitch-Emote-Bereiche aus dem IRC-Tag "emotes" ("25:0-4,6-10/1902:12-16") als [Start, Ende]-Paare */
export const nativeEmoteRanges = (tag: string | null | undefined) => {
	const ranges: [number, number][] = [];
	for (const part of String(tag ?? "").split("/")) {
		const [, positions] = part.split(":");
		for (const range of (positions ?? "").split(",")) {
			const [start, end] = range.split("-").map(Number);
			if (Number.isInteger(start) && Number.isInteger(end)) {
				ranges.push([start, end]);
			}
		}
	}

	return ranges;
};

/** Besteht die Nachricht nur aus Emotes (native laut Tag oder Namen aus den Emote-Sets des Channels)? Mindestens MIN_EMOTES Woerter. */
export const isEmoteOnly = (text: string, emoteTag: string | null | undefined, knownNames: ReadonlySet<string>) => {
	const tokens = [...String(text ?? "").matchAll(/\S+/g)];
	if (tokens.length < MIN_EMOTES) {
		return false;
	}

	const native = nativeEmoteRanges(emoteTag);
	return tokens.every((m) => {
		const start = m.index;
		const end = m.index + m[0].length - 1;
		return native.some(([s, e]) => start >= s && end <= e) || knownNames.has(m[0]);
	});
};

/** Die Welle schreibt auch Texte ("Big shoutout to the mods!", "Please give shoutout") - alexmoderat, 15.11.2026 */
export const isShoutoutText = (text: string | null | undefined) => /shout[\s-]?outs?/i.test(String(text ?? ""));

export const isYoungAccount = (age: { ageDays: number; } | null | undefined) => Boolean(age) && Number.isFinite((age as { ageDays: number; }).ageDays) && (age as { ageDays: number; }).ageDays < MAX_AGE_DAYS;

/** Alle drei Merkmale zusammen */
export const isEmoteWave = (input: { text: string; emoteTag?: string; knownNames: ReadonlySet<string>; login: string; age: { ageDays: number; } | null; }) => (
	(isEmoteOnly(input.text, input.emoteTag, input.knownNames) || isShoutoutText(input.text)) && isGeneratedName(input.login) && isYoungAccount(input.age)
);
