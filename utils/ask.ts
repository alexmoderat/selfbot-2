/**
 * Frage an eine KI wie Supibots $gpt (ninou2, 19.11.2026: "was thinking about an !ask command just like the GPT one from supibot",
 * "if it cost nothing"). Kostenlos ueber das Gratis-Kontingent der Gemini-API (GEMINI_API_KEY aus Google AI Studio, Modell per
 * GEMINI_MODEL, Standard gemini-flash-lite-latest). Aus dem Live-Bot (commands/ask.js, util/ask-conversations.js).
 */
export const DEFAULT_MODEL = "gemini-flash-lite-latest";
export const MAX_QUESTION = 500;
// Lange Antworten auf mehrere Nachrichten verteilt, hoechstens 3 (ninou2, 19.11.2026)
export const PART_SIZE = 440;
export const MAX_PARTS = 3;
export const MAX_ANSWER = PART_SIZE * MAX_PARTS;
// Zusammenfassen nur, wenn die Antwort sehr lang oder voller Daten waere; einfache Antworten normal (ninou2, 19.11.2026)
export const SYSTEM_PROMPT
	= "You are a helpful bot in a Twitch chat. If the question has a simple answer, just answer it normally and naturally "
	+ "in a sentence or two. Only if the full answer would be very long or packed with many facts, numbers or items at "
	+ "once, give a short summary instead: the direct answer first, then only the most important points, easy to read "
	+ "at a glance. Never more than 1000 characters. "
	+ "Answer in the same language as the question. Plain text only: no markdown, no lists, no line breaks, no links.";

export type Turn = { question: string; answer: string; };

/* ---------- Gespraech je User (ninou2, 20.11.2026: askc fuehrt es fort, solange die letzte Frage hoechstens 5 min her ist) ---------- */

export const WINDOW_MS = 5 * 60_000;
export const MAX_TURNS = 6;
const store = new Map<string, { at: number; turns: Turn[]; }>();

/** Bisherige Beitraege des Gespraechs, leer wenn keins laeuft oder es abgelaufen ist */
export const activeTurns = (key: string, now: number = Date.now()): Turn[] => {
	const conversation = store.get(key);
	if (!conversation) {
		return [];
	}
	else if (now - conversation.at > WINDOW_MS) {
		store.delete(key);
		return [];
	}

	return conversation.turns;
};

/** Frage und Antwort merken; keep = an das laufende Gespraech anhaengen, sonst neu beginnen */
export const rememberTurn = (key: string, question: string, answer: string, options: { keep?: boolean; now?: number; } = {}) => {
	const now = options.now ?? Date.now();
	const turns = (options.keep) ? activeTurns(key, now) : [];
	store.set(key, { at: now, turns: [...turns, { question, answer }].slice(-MAX_TURNS) });
	for (const [other, conversation] of store) {
		if (now - conversation.at > WINDOW_MS) {
			store.delete(other);
		}
	}
};

/** Nur fuer Tests */
export const clearConversations = () => store.clear();

/* ---------- Antwort aufbereiten ---------- */

type GeminiBody = { candidates?: { content?: { parts?: { text?: unknown; thought?: boolean; }[]; }; }[]; };

/** Antwort aus der Gemini-Antwort holen; null = gesperrt/leer */
export const extractAnswer = (body: unknown): string | null => {
	const candidate = (body as GeminiBody | null)?.candidates?.[0];
	const parts = (Array.isArray(candidate?.content?.parts)) ? candidate.content.parts : [];
	const text = parts.filter(p => !p.thought && typeof p.text === "string").map(p => p.text as string).join(" ");
	return (text.trim()) ? text : null;
};

/** Eine Zeile, ohne Markdown-Sternchen/Backticks, auf MAX_ANSWER Zeichen gekuerzt (Ende mit …) */
export const cleanAnswer = (text: string) => {
	const line = String(text).replaceAll(/[*_`#]+/g, "").replaceAll(/\s+/g, " ").trim();
	return (line.length > MAX_ANSWER) ? `${line.slice(0, MAX_ANSWER - 1).trimEnd()}…` : line;
};

/** Antwort an Wortgrenzen in Stuecke von hoechstens size Zeichen teilen */
export const splitAnswer = (text: string, size = PART_SIZE) => {
	const parts: string[] = [];
	let rest = text.trim();
	while (rest.length > size) {
		const cut = rest.lastIndexOf(" ", size);
		const at = (cut > size / 2) ? cut : size;
		parts.push(rest.slice(0, at).trimEnd());
		rest = rest.slice(at).trimStart();
	}

	if (rest) {
		parts.push(rest);
	}

	return parts;
};

/* ---------- Gemini ---------- */

export const askGemini = async (question: string, apiKey: string, model = DEFAULT_MODEL, history: readonly Turn[] = []): Promise<{ answer: string; error?: undefined; } | { error: string; answer?: undefined; }> => {
	const response = await core.Got.get("Global")<unknown>({
		url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
		method: "POST",
		headers: { "x-goog-api-key": apiKey },
		json: {
			systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
			contents: [
				...history.flatMap(turn => [
					{ role: "user", parts: [{ text: turn.question }] },
					{ role: "model", parts: [{ text: turn.answer }] }
				]),
				{ role: "user", parts: [{ text: question }] }
			],
			generationConfig: { maxOutputTokens: 512 }
		},
		timeout: { request: 30_000 },
		retry: { limit: 0 }
	});

	if (response.statusCode === 429) {
		return { error: "the free AI limit is used up for now, try again later." };
	}
	else if (response.statusCode === 503) {
		return { error: "the AI is busy right now, try again in a bit." };
	}
	else if (response.statusCode !== 200) {
		console.warn(`[ask] Gemini HTTP ${response.statusCode}: ${JSON.stringify(response.body).slice(0, 300)}`);
		return { error: `the AI didn't answer (status ${response.statusCode}), try again later.` };
	}

	const answer = extractAnswer(response.body);
	return (answer) ? { answer: cleanAnswer(answer) } : { error: "the AI didn't give an answer to that." };
};

/**
 * Gemeinsamer Ablauf von ask und askc: continueChat = an das laufende Gespraech des Users anhaengen (nur wenn die letzte Frage
 * hoechstens 5 Minuten her ist), sonst neues Gespraech. Liefert die Nachrichten, die gesendet werden sollen (erste mit @user).
 */
export const answerQuestion = async (input: { display: string; userKey: string; question: string; invocation: string; continueChat: boolean; }): Promise<string[]> => {
	const { display, userKey, invocation } = input;
	const question = input.question.trim();
	if (!question) {
		return [`@${display}, Usage: ${invocation} <question>`];
	}
	else if (question.length > MAX_QUESTION) {
		return [`@${display}, your question is too long (max ${MAX_QUESTION} characters).`];
	}

	const apiKey = process.env.GEMINI_API_KEY;
	if (!apiKey) {
		return [`@${display}, the AI isn't set up yet.`];
	}

	const history = (input.continueChat) ? activeTurns(userKey) : [];
	try {
		const result = await askGemini(question, apiKey, process.env.GEMINI_MODEL || DEFAULT_MODEL, history);
		if (!result.answer) {
			return [`@${display}, ${result.error}`];
		}

		rememberTurn(userKey, question, result.answer, { keep: history.length > 0 });
		const [first, ...followUps] = splitAnswer(result.answer);
		return [`@${display}, ${first}`, ...followUps];
	}
	catch (e) {
		console.warn(`[ask] ${(e instanceof Error) ? e.message : String(e)}`);
		return [`@${display}, the AI didn't answer, try again later.`];
	}
};
