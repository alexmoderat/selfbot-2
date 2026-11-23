import { SupiDate } from "supi-core";
import { Template } from "./template.ts";
import {
	getDataProperty,
	setDataProperty,
	type UserDataProperty,
	type UserDataValue
} from "./custom-data-properties.ts";

type UserRow = {
	ID: number;
	Name: string;
	Twitch_ID: string | null;
	Started_Using: SupiDate;
};

/** Name fuer Kick-Nutzer, deren Name schon vergeben ist ("@" kommt in Twitch-Namen nicht vor) */
export const kickUserName = (name: string) => `${name}@kick`;

type GetOptions = {
	/** Twitch-ID, falls bekannt - verknuepft bzw. legt den User darueber an */
	twitchId?: string;
};

// Wie Supibots classes/user.ts: ein User_Alias pro Person, per Name nachschlagbar,
// wird beim ersten Auftauchen im Chat angelegt. Namensaenderungen werden ueber die Twitch-ID erkannt.
export class User extends Template {
	ID: number;
	Name: string;
	Twitch_ID: string | null;
	readonly Started_Using: SupiDate;

	static readonly data = new Map<string, User>();
	static readonly #pending = new Map<string, Promise<User>>();

	constructor (data: UserRow) {
		super();
		this.ID = data.ID;
		this.Name = data.Name;
		this.Twitch_ID = data.Twitch_ID;
		this.Started_Using = data.Started_Using;
	}

	async getDataProperty<P extends UserDataProperty> (property: P): Promise<UserDataValue<P> | null> {
		return await getDataProperty("user", this.ID, property) as UserDataValue<P> | null;
	}

	async setDataProperty<P extends UserDataProperty> (property: P, value: UserDataValue<P> | null) {
		await setDataProperty("user", this.ID, property, value);
	}

	getCacheKey () {
		return `selfbot-user-${this.ID}`;
	}

	destroy () {}

	static normalizeUsername (name: string) {
		return name.toLowerCase().replace(/^@/, "").replace(/,$/, "").trim();
	}

	static loadData () {
		// User werden bei Bedarf geladen, nicht alle beim Start
		return Promise.resolve();
	}

	/** Holt einen bekannten User, ohne ihn anzulegen */
	static async get (identifier: string | number): Promise<User | null> {
		if (typeof identifier === "string") {
			const name = User.normalizeUsername(identifier);
			const cached = User.data.get(name);
			if (cached) {
				return cached;
			}

			const row = await core.Query.getRecordset<UserRow | undefined>(rs => rs
				.select("*")
				.from("selfbot_core", "User_Alias")
				.where("Name = %s", name)
				.single()
			);

			return (row) ? User.#store(row) : null;
		}

		for (const user of User.data.values()) {
			if (user.ID === identifier) {
				return user;
			}
		}

		const row = await core.Query.getRecordset<UserRow | undefined>(rs => rs
			.select("*")
			.from("selfbot_core", "User_Alias")
			.where("ID = %n", identifier)
			.single()
		);

		return (row) ? User.#store(row) : null;
	}

	/** Bekannter User per Twitch-ID (z. B. aus selfbot_chat_line.Platform_ID) */
	static async getByTwitchId (twitchId: string): Promise<User | null> {
		for (const user of User.data.values()) {
			if (user.Twitch_ID === twitchId) {
				return user;
			}
		}

		const row = await core.Query.getRecordset<UserRow | undefined>(rs => rs
			.select("*")
			.from("selfbot_core", "User_Alias")
			.where("Twitch_ID = %s", twitchId)
			.single()
		);

		return (row) ? User.#store(row) : null;
	}

	/**
	 * Kick-Nutzer (eigene Zuordnungstabelle, User_Alias bleibt Twitch-Form): per Kick-ID wiedererkannt, auch nach
	 * Umbenennung. Neu und der Name ist schon vergeben -> "name@kick", gleicher Name heisst nicht gleiche Person
	 */
	static async getOrCreateKick (kickId: string, kickName: string): Promise<User> {
		const name = User.normalizeUsername(kickName);
		const link = await core.Query.getRecordset<{ User_Alias: number; Kick_Name: string; } | undefined>(rs => rs
			.select("User_Alias", "Kick_Name")
			.from("selfbot_core", "User_Alias_Kick")
			.where("Kick_ID = %s", kickId)
			.single()
		);

		if (link) {
			const linked = await User.get(link.User_Alias);
			if (linked) {
				if (link.Kick_Name !== name) {
					await core.Query.raw(`UPDATE selfbot_core.User_Alias_Kick SET Kick_Name = '${core.Query.escapeString(name)}' WHERE User_Alias = ${link.User_Alias}`);
				}
				return linked;
			}
		}

		const candidate = (await User.get(name)) ? kickUserName(name) : name;
		const user = await User.getOrCreate(candidate);
		await core.Query.raw(`INSERT INTO selfbot_core.User_Alias_Kick (User_Alias, Kick_ID, Kick_Name) VALUES (${user.ID}, '${core.Query.escapeString(kickId)}', '${core.Query.escapeString(name)}') ON DUPLICATE KEY UPDATE Kick_ID = VALUES(Kick_ID), Kick_Name = VALUES(Kick_Name)`);
		return user;
	}

	/** Holt oder legt einen User an - fuer jeden, der im Chat schreibt */
	static async getOrCreate (name: string, options: GetOptions = {}): Promise<User> {
		const normalized = User.normalizeUsername(name);
		const pending = User.#pending.get(normalized);
		if (pending) {
			return await pending;
		}

		const promise = User.#getOrCreate(normalized, options).finally(() => User.#pending.delete(normalized));
		User.#pending.set(normalized, promise);
		return await promise;
	}

	static async #getOrCreate (name: string, options: GetOptions): Promise<User> {
		const existing = await User.get(name);
		if (existing) {
			if (options.twitchId && existing.Twitch_ID !== options.twitchId) {
				await User.#updateTwitchId(existing, options.twitchId);
			}

			return existing;
		}

		if (options.twitchId) {
			// Gleiche Twitch-ID unter altem Namen -> umbenannt, Datensatz uebernehmen
			const renamed = await core.Query.getRecordset<UserRow | undefined>(rs => rs
				.select("*")
				.from("selfbot_core", "User_Alias")
				.where("Twitch_ID = %s", options.twitchId as string)
				.single()
			);

			if (renamed) {
				User.data.delete(renamed.Name);
				const row = await core.Query.getRow("selfbot_core", "User_Alias");
				await row.load(renamed.ID);
				row.setValues({ Name: name });
				await row.save({ skipLoad: true });

				return User.#store({ ...renamed, Name: name });
			}
		}

		const row = await core.Query.getRow<UserRow>("selfbot_core", "User_Alias");
		row.setValues({
			Name: name,
			Twitch_ID: options.twitchId ?? null
		});
		await row.save();

		return User.#store(row.valuesObject);
	}

	static async #updateTwitchId (user: User, twitchId: string) {
		const row = await core.Query.getRow("selfbot_core", "User_Alias");
		await row.load(user.ID);
		row.setValues({ Twitch_ID: twitchId });
		await row.save({ skipLoad: true });
		user.Twitch_ID = twitchId;
	}

	static #store (row: UserRow): User {
		const user = new User(row);
		User.data.set(user.Name, user);
		return user;
	}
}
