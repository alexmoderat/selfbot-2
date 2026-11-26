// Erkennt Command-Aufrufe wie sb-v2s Router.parseInvocation:
//   "<prefix> ping"  (Prefix + Leerzeichen, z. B. "sb ping")
//   "<prefix>ping"   (Prefix direkt am Command, z. B. "?ping")
//   "!ping"          (Zweit-Prefix, nur fuer Commands mit Flag "no-prefix")
// Ein nacktes Wort ohne Prefix loest nie etwas aus.

export const ALT_PREFIX = "!";

/**
 * Grund, warum ein Prefix nicht geht, sonst null. Hoechstens 3 Zeichen, damit niemand Namen als Prefix setzt (pumpi3, 03.11.2026:
 * "prevent that people use other people's nicknames"; ninou2: "YourWord/symbol (max 3 characters)", "sb setprefix bot").
 * "/" und "." sind Twitchs eigene Befehle, Leerzeichen kann parseInvocation nicht.
 */
export const prefixProblem = (prefix: string): string | null => {
	if (/\s/.test(prefix)) {
		return "it can't contain spaces";
	}
	else if ([...prefix].length > 3) {
		return "it can be 3 characters at most";
	}
	else if (prefix.startsWith("/") || prefix.startsWith(".")) {
		return "Twitch uses / and . for its own commands";
	}

	return null;
};

export type ParsedInvocation = {
	invocation: string;
	args: string[];
	/** Kam ueber das Zweit-Prefix, ohne dass ein no-prefix-Command passt (nur Custom Commands, Block 4) */
	altOnly: boolean;
	/** Ueber welches Prefix aufgerufen wurde - fuer Usage-/Bestaetigungs-Antworten */
	usedPrefix: string;
};

export const parseInvocation = (
	message: string,
	prefix: string,
	isNoPrefixCommand: (invocation: string) => boolean,
	altPrefix: string = ALT_PREFIX
): ParsedInvocation | null => {
	const trimmed = message.trim();
	const lower = trimmed.toLowerCase();
	const p = prefix.toLowerCase();
	const words = trimmed.split(/\s+/);
	const firstToken = (words[0] ?? "").toLowerCase();

	// Zweit-Prefix zuerst, sonst wuerde bei Prefix "!" alles darueber laufen
	if (altPrefix !== p && firstToken.startsWith(altPrefix) && firstToken.length > altPrefix.length) {
		const invocation = firstToken.slice(altPrefix.length);
		return {
			invocation,
			args: words.slice(1),
			altOnly: !isNoPrefixCommand(invocation),
			usedPrefix: altPrefix
		};
	}

	if (lower.startsWith(`${p} `)) {
		const rest = trimmed.slice(p.length + 1).trim().split(/\s+/).filter(Boolean);
		if (rest.length === 0) {
			return null;
		}

		return { invocation: rest[0].toLowerCase(), args: rest.slice(1), altOnly: false, usedPrefix: `${prefix} ` };
	}

	if (lower.startsWith(p) && trimmed.length > p.length) {
		const rest = trimmed.slice(p.length).trim().split(/\s+/).filter(Boolean);
		if (rest.length === 0) {
			return null;
		}

		return { invocation: rest[0].toLowerCase(), args: rest.slice(1), altOnly: false, usedPrefix: prefix };
	}

	return null;
};

/** Argumente, die etwas loeschen oder zuruecksetzen; Commands mit Flag "confirm" fragen dann nach (ninou2, 06.10.2026) */
export const DESTRUCTIVE_ARGS = new Set(["reset", "delete", "remove", "removephrase", "clear", "wipe", "purge"]);

export type ConfirmCheck = { destructive: boolean; confirmed: boolean; args: string[]; };

/** Erkennt destruktive Aufrufe; das abschliessende "yes" wird entfernt, bevor der Command es sieht */
export const checkConfirmation = (args: readonly string[]): ConfirmCheck => {
	const destructive = args.some(i => DESTRUCTIVE_ARGS.has(i.toLowerCase()));
	const confirmed = destructive && args.length > 0 && args.at(-1)?.toLowerCase() === "yes";
	return {
		destructive,
		confirmed,
		args: (confirmed) ? args.slice(0, -1) : [...args]
	};
};

/**
 * ninou2, 06.10.2026: fehlt ein Pflichtargument (<...> in der Usage, ohne Alternativen mit |),
 * antwortet der Bot mit der Usage statt den Command auszufuehren.
 */
export const isMissingRequiredArgument = (usage: string | null, args: readonly string[]): boolean => (
	args.length === 0
	&& Boolean(usage)
	&& /<[^>]+>/.test(usage as string)
	&& !(usage as string).includes("|")
);

/**
 * "!" in einem Channel des utility-bots: kennt der utility-bot den Command (oder den Custom Command), antwortet er,
 * der selfbot bleibt still. Alles andere beantwortet der selfbot (ninou2, 24.10.2026: alle Commands mit "!").
 * Auch fuer alexmoderat selbst: die Ausnahme "der utility-bot ignoriert das Bot-Konto" war falsch - er war nur taub
 * (Webhook nach dem Umstieg tot); seit er wieder hoert, antworteten beide (!report doppelt, 27.10.2026).
 */
export const isAltPrefixOwnedElsewhere = (
	parsed: Pick<ParsedInvocation, "usedPrefix" | "invocation">,
	channelName: string | null,
	utilityChannels: readonly string[],
	utilityKnows: (invocation: string) => boolean = () => true
) => (
	parsed.usedPrefix === ALT_PREFIX
	&& channelName !== null
	&& utilityChannels.includes(channelName.toLowerCase())
	&& utilityKnows(parsed.invocation)
);

/**
 * "!" in einem utility-Channel, den der utility-bot nicht beantwortet: dort gilt "!" wie der normale Prefix fuer alle Commands
 * (ninou2 und im_row1 tippen "!ll", "!bw", "!csi" ...), nicht nur fuer no-prefix-Commands.
 */
export const isAltPrefixFullCommand = (
	parsed: Pick<ParsedInvocation, "usedPrefix" | "altOnly">,
	channelName: string | null,
	utilityChannels: readonly string[]
) => (
	parsed.usedPrefix === ALT_PREFIX
	&& parsed.altOnly
	&& channelName !== null
	&& utilityChannels.includes(channelName.toLowerCase())
);
