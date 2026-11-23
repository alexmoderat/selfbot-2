import { SupiError, type CacheValue } from "supi-core";

// Gemeinsame Basis wie Supibots classes/template.ts: Cache-Helfer pro Instanz und
// das statische initialize() -> loadData()-Muster fuer DB-gestuetzte Klassen.

type KeyLike = string | Record<string, string>;
type SetCacheOptions = { expiry?: number; };

export abstract class Template {
	abstract getCacheKey (): string;
	abstract destroy (): void;

	async getCacheData (key: KeyLike): Promise<CacheValue> {
		const keys = (typeof key === "string") ? { type: key } : key;
		return await core.Cache.getByPrefix(this.getCacheKey(), { keys });
	}

	async setCacheData (key: KeyLike, value: CacheValue, options: SetCacheOptions = {}) {
		if (typeof value === "undefined") {
			throw new SupiError({ message: "Value must be passed to cache" });
		}

		const keys = (typeof key === "string") ? { type: key } : key;
		return await core.Cache.setByPrefix(this.getCacheKey(), value, { keys, ...options });
	}

	static async initialize () {
		await this.loadData();
	}

	static loadData (): Promise<void> {
		throw new SupiError({
			message: `Class ${this.name} must implement the static loadData method`
		});
	}

	static async reloadData () {
		await this.loadData();
	}
}
