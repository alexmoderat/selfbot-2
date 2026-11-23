import { SupiError } from "supi-core";
import { Template } from "./template.ts";
import type { Platform } from "../platforms/template.ts";
import {
	getDataProperty,
	setDataProperty,
	type ChannelDataProperty,
	type ChannelDataValue
} from "./custom-data-properties.ts";

export const privateMessageChannelSymbol: unique symbol = Symbol("private-message-channel");

export type ChannelMode = "Inactive" | "Read" | "Write" | "VIP" | "Moderator";
type ChannelRow = {
	ID: number;
	Name: string;
	Platform: number;
	Specific_ID: string | null;
	Mode: ChannelMode;
	Description: string | null;
	Links_Allowed: boolean;
	Logging: string | null;
};

export type LoggingType = "Lines" | "Meta";
/** SET-Spalte "Lines,Meta" -> Set */
export const parseLogging = (raw: string | null | undefined): Set<LoggingType> => new Set(
	String(raw ?? "").split(",").filter((i): i is LoggingType => i === "Lines" || i === "Meta")
);

// Wie Supibots classes/channel.ts: alle Channels beim Start aus der DB, Zugriff per ID oder Name+Plattform.
export class Channel extends Template {
	readonly ID: number;
	Name: string;
	readonly Platform: Platform;
	readonly Specific_ID: string | null;
	Mode: ChannelMode;
	Description: string | null;
	// Wie Supibot: Links in Antworten erlaubt? (Supibots Pajbot-API-Pruefung bewusst weggelassen:
	// der Bot ist fast ueberall Mod, Pajbot bestraft Mods nicht - alexmoderat, 23.10.2026)
	readonly Links_Allowed: boolean;
	/** Wie Supibot: "Lines" = jede Nachricht in selfbot2_chat_line.<channel>, "Meta" = Message_Meta_User_Alias */
	readonly Logging: Set<LoggingType>;

	static readonly data = new Map<number, Channel>();

	constructor (data: ChannelRow, platform: Platform) {
		super();
		this.ID = data.ID;
		this.Name = data.Name;
		this.Platform = platform;
		this.Specific_ID = data.Specific_ID;
		this.Mode = data.Mode;
		this.Description = data.Description;
		this.Links_Allowed = Boolean(data.Links_Allowed);
		this.Logging = parseLogging(data.Logging);
	}

	/** Tabellenname in selfbot2_chat_line (wie Supibots getDatabaseName, nur Twitch) */
	getDatabaseName () {
		return this.Name;
	}

	/** Darf der Bot hier schreiben? */
	/** Wie Supibots Channel.isLive: ob der Stream gerade laeuft (null = unbekannt) */
	async isLive (): Promise<boolean | null> {
		return await this.Platform.isChannelLive(this);
	}

	get writable () {
		return (this.Mode !== "Inactive" && this.Mode !== "Read");
	}

	/** Wie Supibot: auf Twitch einfach der Channelname */
	getFullName () {
		return (this.Platform.name === "twitch") ? this.Name : `${this.Platform.name}-${this.Name}`;
	}

	async send (message: string) {
		if (!this.writable) {
			return;
		}

		await this.Platform.send(message, this);
	}

	async getDataProperty<P extends ChannelDataProperty> (property: P): Promise<ChannelDataValue<P> | null> {
		return await getDataProperty("channel", this.ID, property) as ChannelDataValue<P> | null;
	}

	async setDataProperty<P extends ChannelDataProperty> (property: P, value: ChannelDataValue<P> | null) {
		await setDataProperty("channel", this.ID, property, value);
	}

	async saveProperty (property: "Mode" | "Name" | "Description", value: string | null) {
		const row = await core.Query.getRow("selfbot2_core", "Channel");
		await row.load(this.ID);
		row.setValues({ [property]: value });
		await row.save({ skipLoad: true });

		if (property === "Mode") {
			this.Mode = value as ChannelMode;
		}
		else if (property === "Name") {
			// Wie Supibots fixChannelRename: die Log-Tabelle wandert mit
			const oldName = this.Name;
			this.Name = value as string;
			if (oldName !== this.Name && await core.Query.isTablePresent("selfbot2_chat_line", oldName)) {
				await core.Query.raw(`RENAME TABLE selfbot2_chat_line.\`${oldName}\` TO selfbot2_chat_line.\`${this.Name}\``);
			}
		}
		else {
			this.Description = value;
		}
	}

	getCacheKey () {
		return `selfbot-channel-${this.ID}`;
	}

	destroy () {}

	static async loadData () {
		const { Platform } = await import("../platforms/template.ts");
		const rows = await core.Query.getRecordset<ChannelRow[]>(rs => rs
			.select("ID", "Name", "Platform", "Specific_ID", "Mode", "Description", "Links_Allowed", "Logging")
			.from("selfbot2_core", "Channel")
		);

		Channel.data.clear();
		for (const row of rows) {
			const platform = Platform.get(row.Platform);
			if (!platform) {
				continue; // Plattform nicht aktiv
			}

			Channel.data.set(row.ID, new Channel(row, platform));
		}
	}

	static get (identifier: Channel | number | string, platform?: Platform | null): Channel | null {
		if (identifier instanceof Channel) {
			return identifier;
		}
		else if (typeof identifier === "number") {
			return Channel.data.get(identifier) ?? null;
		}

		const name = identifier.toLowerCase().replace(/^#/, "");
		for (const channel of Channel.data.values()) {
			if (channel.Name === name && (!platform || channel.Platform === platform)) {
				return channel;
			}
		}

		return null;
	}

	static getBySpecificId (specificId: string, platform: Platform): Channel | null {
		for (const channel of Channel.data.values()) {
			if (channel.Specific_ID === specificId && channel.Platform === platform) {
				return channel;
			}
		}

		return null;
	}

	static getJoinableForPlatform (platform: Platform): Channel[] {
		return [...Channel.data.values()].filter(i => i.Platform === platform && i.Mode !== "Inactive");
	}

	static async add (name: string, platform: Platform, mode: ChannelMode, specificId: string): Promise<Channel> {
		const existing = Channel.getBySpecificId(specificId, platform);
		if (existing) {
			throw new SupiError({ message: "Channel already exists", args: { name, specificId } });
		}

		const row = await core.Query.getRow<ChannelRow>("selfbot2_core", "Channel");
		row.setValues({
			Name: name.toLowerCase(),
			Platform: platform.ID,
			Specific_ID: specificId,
			Mode: mode
		});
		await row.save();

		const channel = new Channel({
			...row.valuesObject,
			Links_Allowed: true,
			Logging: "Lines,Meta"
		}, platform);
		Channel.data.set(channel.ID, channel);
		return channel;
	}
}
