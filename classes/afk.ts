import * as z from "zod";
import { SupiDate } from "supi-core";

import { Template } from "./template.ts";
import type { User } from "./user.ts";
import type { Channel } from "./channel.ts";

import rawAfkDefinitions from "./afk-definitions.json" with { type: "json" };

// Wie Supibots classes/afk.ts - ohne Metriken, Filter-Unping und Mirror (gibt es hier nicht)

export const afkStatuses = ["afk", "gn", "brb", "shower", "poop", "lurk", "work", "study", "nap", "food"] as const;
export type Status = typeof afkStatuses[number];

const specialSuffixesSchema = z.object({
	foodEmojis: z.array(z.string())
});
const responsesSchema = z.object({
	responses: z.object({
		static: z.record(z.enum(afkStatuses), z.array(z.string()).min(1)),
		duration: z.partialRecord(z.enum(afkStatuses), z.array(z.object({
			interval: z.union([
				z.tuple([z.number(), z.number()]),
				z.tuple([z.number(), z.null()])
			]),
			responses: z.array(z.string()).min(1)
		})))
	}),
	invocations: z.array(z.object({
		name: z.enum(afkStatuses),
		aliases: z.array(z.string()).min(1).optional(),
		status: z.string(),
		textSuffix: z.string().nullable(),
		specialSuffix: specialSuffixesSchema.keyof().optional(),
		noTextString: z.string()
	})),
	specialSuffixes: specialSuffixesSchema
});

export const afkDefinitions = responsesSchema.parse(rawAfkDefinitions);
const { responses } = afkDefinitions;

type DurationStatus = {
	interval: [number, number | null];
	responses: string[];
};
const durationStatuses = responses.duration as Partial<Record<Status, DurationStatus[]>>;

export const NO_TEXT_AFK = "(no message)";
const DEFAULT_AFK_STATUS = "afk";

type ConstructorData = {
	ID: AwayFromKeyboard["ID"];
	User_Alias: AwayFromKeyboard["User_Alias"];
	Started: AwayFromKeyboard["Started"];
	Text: AwayFromKeyboard["Text"] | null;
	Status?: AwayFromKeyboard["Status"];
};

export type NewAfkData = ConstructorData & {
	Interrupted_ID?: AwayFromKeyboard["ID"] | null;
};

/** Waehlt den Rueckkehr-Spruch: dauerabhaengig (z. B. "gn" nach 5 Minuten), sonst statisch */
export const pickStatusMessage = (status: Status, minutesDelta: number) => {
	const durationDefinitions = durationStatuses[status];
	if (durationDefinitions) {
		for (const definition of durationDefinitions) {
			const minimum = definition.interval[0];
			const maximum = definition.interval[1] ?? Infinity;

			if (minimum < minutesDelta && minutesDelta < maximum) {
				return core.Utils.randArray(definition.responses);
			}
		}
	}

	return core.Utils.randArray(responses.static[status]);
};

export class AwayFromKeyboard extends Template {
	readonly ID: number;
	readonly User_Alias: number;
	readonly Started: SupiDate;
	readonly Text: string;
	readonly Status: Status;

	static readonly data: Map<number, AwayFromKeyboard> = new Map();

	constructor (data: ConstructorData) {
		super();

		this.ID = data.ID;
		this.User_Alias = data.User_Alias;
		this.Started = data.Started;
		this.Text = data.Text ?? NO_TEXT_AFK;
		this.Status = data.Status ?? DEFAULT_AFK_STATUS;
	}

	destroy () {}
	getCacheKey () {
		return `selfbot-afk-${this.ID}`;
	}

	static async reloadData () {
		AwayFromKeyboard.data.clear();
		await this.loadData();
	}

	static async loadData () {
		const data = await core.Query.getRecordset<ConstructorData[]>(rs => rs
			.select("*")
			.from("selfbot2_core", "AFK")
			.where("Active = %b", true)
		);

		for (const record of data) {
			const afk = new AwayFromKeyboard(record);
			AwayFromKeyboard.data.set(afk.User_Alias, afk);
		}
	}

	/** Beendet einen aktiven Status und kuendigt die Rueckkehr an - aufgerufen bei jeder Chatnachricht */
	static async checkActive (userData: User, channelData: Channel, displayName: string = userData.Name) {
		// Extract the AFK data synchronously, *FIRST*, before anything else is awaited!
		// This makes sure that no more (possibly incorrect) messages are sent before the response is put together.
		const data = AwayFromKeyboard.data.get(userData.ID);
		if (!data) {
			return;
		}

		// Very important to immediately remove the AFK status from the AFK data Map
		AwayFromKeyboard.data.delete(userData.ID);

		// This should only ever update one row, if everything is working properly.
		await core.Query.getRecordUpdater(ru => ru
			.update("selfbot2_core", "AFK")
			.set("Active", false)
			.set("Ended", new SupiDate())
			.where("ID = %n", data.ID)
		);

		const minutesDelta = (SupiDate.now() - data.Started.getTime()) / 60_000;
		// Supibots Sprueche nennen Commands mit "$" - durch den echten Prefix ersetzen
		const statusMessage = pickStatusMessage(data.Status, minutesDelta).replaceAll("$", sb.Command.prefix);
		const message = `@${displayName} ${statusMessage}: ${data.Text} (${core.Utils.timeDelta(data.Started)})`;

		await channelData.send(message);
	}

	static get (identifier: AwayFromKeyboard | User | number) {
		if (identifier instanceof AwayFromKeyboard) {
			return identifier;
		}
		else if (typeof identifier === "number") {
			const values = [...AwayFromKeyboard.data.values()];
			return values.find(i => i.ID === identifier) ?? null;
		}
		else {
			return AwayFromKeyboard.data.get(identifier.ID) ?? null;
		}
	}

	/**
	 * Sets a new AFK status, optionally also extending ("interrupting") an existing one by providing
	 * an `Interrupted_ID` property. This means the ID in that property is the original AFK status,
	 * and the new one is supposed to continue its duration.
	 */
	static async set (userData: User, data: Partial<NewAfkData> = {}) {
		const now = new SupiDate();
		const afkData = {
			Active: true,
			User_Alias: userData.ID,
			Text: data.Text ?? null,
			Started: data.Started ?? now,
			Status: data.Status ?? DEFAULT_AFK_STATUS,
			Interrupted_ID: data.Interrupted_ID ?? null
		} as const;

		const row = await core.Query.getRow<ConstructorData>("selfbot2_core", "AFK");
		row.setValues(afkData);

		await row.save({ skipLoad: false });

		const afk = new AwayFromKeyboard({
			ID: row.values.ID,
			User_Alias: userData.ID,
			Text: data.Text ?? NO_TEXT_AFK,
			Started: data.Started ?? now,
			Status: data.Status ?? DEFAULT_AFK_STATUS
		});

		AwayFromKeyboard.data.set(userData.ID, afk);
		return afk;
	}
}
