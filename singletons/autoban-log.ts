import type { Channel } from "../classes/channel.ts";

/**
 * Wer welchen Autoban-Schalter wann umgelegt hat (alexmoderat, 03.11.2026, nachdem "autoban all" in #dburgers2 aus war und
 * niemand wusste warum). Schreibt nur echte Aenderungen, das Dashboard speichert sonst bei jedem Klick mit.
 */
const escape = (value: string) => core.Query.escapeString(value);

export const setAutobanSwitch = async (channel: Channel, property: "autobanDisabled" | "autobanPromoDisabled" | "autobanAgecheckDisabled" | "autobanSpamDisabled", disabled: boolean, changedBy: string, source: "command" | "dashboard") => {
	const before = (await channel.getDataProperty(property)) === true;
	await channel.setDataProperty(property, disabled);
	if (before === disabled) {
		return;
	}

	console.warn(`[autoban-log] #${channel.Name}: ${property} = ${disabled} durch ${changedBy} (${source})`);
	await core.Query.raw(`
		INSERT INTO selfbot2_data.Autoban_Log (Channel, Property, Disabled, Changed_By, Source)
		VALUES (${channel.ID}, '${escape(property)}', ${(disabled) ? 1 : 0}, '${escape(changedBy)}', '${source}')
	`).catch((e: unknown) => console.warn("[autoban-log] Eintrag fehlgeschlagen", e));
};

export const lastAutobanChange = async (channel: Channel, property: string) => {
	const rows = await core.Query.raw(`
		SELECT Changed_By, Source, DATE_FORMAT(Changed, '%Y-%m-%d %H:%i') AS Changed_At FROM selfbot2_data.Autoban_Log
		WHERE Channel = ${channel.ID} AND Property = '${escape(property)}' ORDER BY ID DESC LIMIT 1
	`) as { Changed_By: string; Source: string; Changed_At: string; }[];
	return rows[0] ?? null;
};

export const formatAutobanChange = (change: { Changed_By: string; Source: string; Changed_At: string; } | null) => (
	(change) ? `last changed by ${change.Changed_By} via ${change.Source} on ${change.Changed_At}` : "no recorded change yet"
);
