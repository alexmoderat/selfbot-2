// Reine Helfer fuer den Command "roles": Mod-/VIP-Rollen eines Users aus dem eigenen Bestand (Role_Entry).

import type { Role } from "./role-crawl.ts";

export type RoleRow = { Channel_Login: string; Role: Role; };

const LABELS: Record<Role, string> = { mod: "Mod", vip: "VIP" };

/** Channel-Namen je Rolle, ohne Doppelte, alphabetisch */
export const groupRoles = (rows: readonly RoleRow[]) => {
	const pick = (role: Role) => [...new Set(rows.filter(i => i.Role === role).map(i => i.Channel_Login.toLowerCase()))]
		.sort((a, b) => a.localeCompare(b));

	return { mod: pick("mod"), vip: pick("vip") };
};

const plural = (count: number) => `${count} channel${(count === 1) ? "" : "s"}`;

/**
 * Antworttext. "at least", weil nur bekannte Channels zaehlen (alexmoderat, 27.11.2026: eigener Lookup, "roles.tv ist ja
 * anscheinend buggy") - der Bestand ist nie ganz Twitch.
 */
export const formatRoleLookup = (target: string, parts: readonly { role: Role; count: number; url: string | null; }[], checked: number) => {
	const source = `(own data, ${checked.toLocaleString("en-US")} channels checked)`;
	const found = parts.filter(i => i.count > 0);
	if (found.length === 0) {
		return `I don't know of any mod or VIP roles for ${target} ${source}.`;
	}

	const text = found.map(i => `${LABELS[i.role]} in at least ${plural(i.count)}${(i.url) ? `: ${i.url}` : ""}`).join(" | ");
	return `${target} - ${text} ${source}`;
};
