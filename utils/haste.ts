import { SupiError } from "supi-core";

// Haste-Uploads wie sb-v2 (v2/utils/haste.ts): eigener Server zuerst, clipzy als Rueckfall.

const CLIPZY_ENDPOINT = "https://clipzy.org/api/haste/paste";
const CLIPZY_VIEW = "https://clipzy.org/haste";
/** Eigener Haste-Server (nginx -> 127.0.0.1:7777), groessere Schrift als clipzy (ninou2, 20.09.2026) */
const OWN_BASE = "https://paste.alexmoderat.eu";

export const uploadToHaste = async (text: string, options: { raw?: boolean; } = {}): Promise<string> => {
	const response = await core.Got.get("Global")<{ id?: string; }>({
		method: "POST",
		url: CLIPZY_ENDPOINT,
		json: { content: text }
	});

	const id = response.body.id;
	if (!response.ok || !id) {
		throw new SupiError({ message: "Haste upload returned no ID", args: { statusCode: response.statusCode } });
	}

	// Manche Commands verlinken die Roh-Ansicht, andere die normale
	return (options.raw) ? `${CLIPZY_VIEW}/raw/${id}` : `${CLIPZY_VIEW}/${id}`;
};

/** hash "cmds" -> cmdlist.js auf dem eigenen Server rendert Rahmen und Trennlinien */
export const uploadToOwnHaste = async (text: string, options: { hash?: string; } = {}): Promise<string> => {
	try {
		const response = await core.Got.get("Global")<{ key?: string; }>({
			method: "POST",
			url: `${OWN_BASE}/documents`,
			body: text,
			headers: { "Content-Type": "text/plain" }
		});

		const key = response.body.key;
		if (!response.ok || !key) {
			throw new SupiError({ message: "Own haste upload returned no key" });
		}

		return `${OWN_BASE}/${key}${(options.hash) ? `#${options.hash}` : ""}`;
	}
	catch {
		return await uploadToHaste(text, { raw: true });
	}
};

/** Liste mit Titelzeile und Trennlinie, wie im alten Bot einheitlich verwendet */
export const uploadList = async (title: string, items: string[], options: { raw?: boolean; } = {}) => {
	const text = `${title} (${items.length} total)\n${"=".repeat(40)}\n${items.join("\n")}`;
	return await uploadToHaste(text, options);
};
