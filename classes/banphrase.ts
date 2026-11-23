import { SupiDate, SupiError } from "supi-core";
import { transliterate as executeTransliteration } from "transliteration";

import { Template } from "./template.ts";
import { asciiArtRegex, emojiRegex, linkRegex, whitespaceRegex } from "../utils/regexes.ts";
import { TWITCH_ANTIPING_CHARACTER } from "../utils/command-utils.ts";
import { getConfig } from "../config.ts";
import type { Channel } from "./channel.ts";

// Wie Supibots classes/banphrase.ts: Ausgabe-Filter fuer alles, was der BOT sendet (nicht die
// Moderations-Banphrases gegen Chatter - die liegen in singletons/moderation-phrases.ts).
// Regeln stehen als JS-Funktion in selfbot2_core.Banphrase.Code. Supibots Pajbot-API-Pruefung und die Regel-Art
// "API response" sind bewusst weggelassen (der Bot ist fast ueberall Mod, Pajbot bestraft Mods nicht).

const { values } = getConfig();
const inactiveSymbol: unique symbol = Symbol("banphrase-inactive");

const getBanphraseConfigData = () => ({
	TWITCH_ANTIPING_CHARACTER,
	massPingBanphraseThreshold: values.massPingBanphraseThreshold,
	transliterate: (input: string) => executeTransliteration(input),
	asciiArtRegex,
	emojiRegex,
	linkRegex,
	whitespaceRegex,
	Date: SupiDate
} as const);

export type Type = "Denial" | "API response" | "Custom response" | "Replacement" | "Inactive";
type ConstructorData = {
	ID: Banphrase["ID"];
	Type: Banphrase["Type"];
	Platform: Banphrase["Platform"];
	Channel: Banphrase["Channel"];
	Code: string;
};

type BanphraseExecuteResult =
	| { passed: true; string: string; }
	| { passed: false; string: string | null; };

type BanphraseConfigData = ReturnType<typeof getBanphraseConfigData>;
type BanphraseCodeFunction = (message: string, configData?: BanphraseConfigData) => string | null | undefined | Promise<string | null | undefined>;

const isBanphraseFunction = (input: unknown): input is BanphraseCodeFunction => (typeof input === "function");

export class Banphrase extends Template {
	readonly ID: number;
	readonly Type: Type;
	readonly Platform: number | null = null;
	readonly Channel: Channel["ID"] | null = null;
	readonly Code: BanphraseCodeFunction;
	Active: boolean = true;

	static readonly data: Map<Banphrase["ID"], Banphrase> = new Map();

	constructor (data: ConstructorData) {
		super();

		this.ID = data.ID;
		this.Type = data.Type;
		this.Platform = data.Platform;
		this.Channel = data.Channel;

		// Supibot nutzt eval(); new Function hat keinen Zugriff auf den lokalen Scope. Der Code kommt nur aus der DB.
		// eslint-disable-next-line @typescript-eslint/no-implied-eval
		const code: unknown = new Function(`return (${data.Code});`)();
		if (!isBanphraseFunction(code)) {
			throw new SupiError({
				message: "Invalid function definition passed to Banphrase",
				args: { ID: this.ID, type: typeof code }
			});
		}

		this.Code = code;
	}

	async execute (message: string): Promise<string | null | undefined | typeof inactiveSymbol> {
		if (!this.Active) {
			return inactiveSymbol;
		}

		try {
			return await this.Code(message, getBanphraseConfigData());
		}
		catch (e) {
			console.warn("Banphrase fehlgeschlagen", { message, id: this.ID, e });
			return message;
		}
	}

	destroy () {}

	getCacheKey () {
		return `selfbot-banphrase-${this.ID}`;
	}

	static async loadData () {
		const data = await core.Query.getRecordset<ConstructorData[]>(rs => rs
			.select("Banphrase.*")
			.from("selfbot2_core", "Banphrase")
			.where("Type <> %s", "Inactive")
			.orderBy("Priority DESC")
		);

		for (const record of data) {
			try {
				const banphrase = new Banphrase(record);
				Banphrase.data.set(banphrase.ID, banphrase);
			}
			catch (e) {
				console.warn("Banphrase konnte nicht geladen werden", { id: record.ID, e });
			}
		}
	}

	static async reloadData () {
		Banphrase.data.clear();
		await Banphrase.loadData();
	}

	static get (identifier: Banphrase | Banphrase["ID"]) {
		if (identifier instanceof Banphrase) {
			return identifier;
		}

		return Banphrase.data.get(identifier) ?? null;
	}

	static async execute (message: string, channelData: Channel | null): Promise<BanphraseExecuteResult> {
		let resultMessage = message;
		const channelId = channelData?.ID ?? null;
		const platformId = channelData?.Platform.ID ?? null;

		for (const banphrase of Banphrase.data.values()) {
			if (!banphrase.Active) {
				continue;
			}
			else if (banphrase.Type === "API response") {
				continue; // nur fuer die (weggelassene) Pajbot-API
			}
			else if (banphrase.Channel !== null && banphrase.Channel !== channelId) {
				continue;
			}
			else if (banphrase.Platform !== null && banphrase.Platform !== platformId) {
				continue;
			}

			const result = await banphrase.execute(resultMessage);
			if (result === inactiveSymbol) {
				continue;
			}

			if (typeof result !== "undefined") {
				// Return immediately if the message was deemed to be ignored, or responded to with a custom response
				if (banphrase.Type !== "Replacement") {
					return {
						string: result || null,
						passed: false
					};
				}
				// Otherwise, keep replacing the banphrases in a message
				else if (typeof result !== "string") {
					throw new SupiError({
						message: "Assert error: Non-string result of a Replacement Banphrase",
						args: { id: banphrase.ID }
					});
				}

				resultMessage = result;
			}
		}

		return {
			string: resultMessage,
			passed: true
		};
	}
}
