import { declare } from "../../classes/command.ts";
import type { ModerationPhrase, PhraseChanges } from "../../singletons/moderation-phrases.ts";
import { uploadToHaste } from "../../utils/haste.ts";
import { validateBanphraseReason } from "../../utils/ban-reason.ts";

/** Grund-Pflicht nur fuer neue Phrasen - ein erneutes addbp auf eine vorhandene aendert nur die angegebenen Felder */
const reasonError = (list: readonly ModerationPhrase[], phrase: string, name: string | undefined) => (
	(list.some(i => i.Phrase === phrase)) ? null : validateBanphraseReason(name, phrase)
);

const MAX_TIMEOUT_SECONDS = 1_209_600; // 14 Tage, Twitchs Obergrenze

/** --flags aus den Argumenten ziehen, Rest zurueckgeben */
const extractFlags = (args: string[]) => {
	const flags = new Set<string>();
	const rest = [];
	for (const arg of args) {
		if (/^--./.test(arg)) {
			flags.add(arg.slice(2).toLowerCase());
		}
		else {
			rest.push(arg);
		}
	}

	return { flags, rest };
};

/** trigger:/regex/flags oder trigger:wort -> { phrase, isRegex, regexFlags } */
export const parseTrigger = (raw: string | undefined) => {
	if (!raw) {
		return null;
	}

	const match = raw.match(/^\/(.+)\/([a-z]*)$/);
	if (match) {
		return { phrase: match[1], isRegex: true, regexFlags: match[2] || "i" };
	}

	return { phrase: raw, isRegex: false, regexFlags: "i" };
};

/** length:-1 = permanent, sonst 1 s bis 14 Tage */
export const parseLength = (length: number | undefined) => {
	if (length === undefined || Number.isNaN(length)) {
		return null;
	}

	return (length === -1) ? null : Math.min(Math.max(length, 1), MAX_TIMEOUT_SECONDS);
};

/** Fuer addPhrase: nur angegebene Werte weiterreichen, damit ein erneutes Anlegen nichts zuruecksetzt */
type ExtraParams = {
	name?: string; length?: number; active?: boolean; online?: boolean; offline?: boolean;
	incremental?: boolean; multiplier?: number; silent?: boolean; keywords?: string;
};

/** keywords:"a,b" -> Liste; leerer Text = Stichworte entfernen */
export const parseKeywordList = (raw: string | undefined) => (raw === undefined) ? undefined : raw.split(",").map(i => i.trim()).filter(Boolean);

const addOptions = (flags: Set<string>, p: ExtraParams) => ({
	...((flags.has("ignorevip")) ? { ignoreVip: true } : {}),
	...((flags.has("ignoresub")) ? { ignoreSub: true } : {}),
	...((flags.has("escalate")) ? { escalate: true } : {}),
	...((p.active !== undefined) ? { active: p.active } : {}),
	...((p.online !== undefined) ? { online: p.online } : {}),
	...((p.offline !== undefined) ? { offline: p.offline } : {}),
	...((p.incremental !== undefined) ? { incremental: p.incremental } : {}),
	...((p.multiplier !== undefined) ? { multiplier: Math.min(Math.max(p.multiplier, 1), 10) } : {}),
	...((p.silent !== undefined) ? { silent: p.silent } : {}),
	...((p.keywords !== undefined) ? { titleKeywords: parseKeywordList(p.keywords) } : {}),
	...((p.name !== undefined) ? { name: p.name } : {}),
	...((p.length !== undefined) ? { duration: parseLength(p.length) } : {})
});

/** Genau eine Phrase per UUID(-Anfang), Name, Wortlaut oder Grund - sonst die Fehlerantwort */
const pickOne = (list: readonly ModerationPhrase[], key: string) => {
	const hits = sb.modules.moderation.phrases.findByKey(list, key);
	if (hits.length > 1) {
		return { error: `"${key}" matches more than one banphrase — use the ID` };
	}

	return (hits.length === 1) ? { phrase: hits[0] } : { error: null };
};

const editUsage = (channel: boolean) => `${(channel) ? "ceditbp <channel> <id|phrase>" : "editbp <id|name|phrase>"} [trigger:<phrase|/regex/flags>] [name:"reason"] [length:seconds|-1] [ignorevip:true|false] [ignoresub:true|false] [escalate:true|false] [active|online|offline|incremental|silent:true|false] [multiplier:1.5] [keywords:"a,b"]`;

/**
 * Banphrases verwalten - global und je Channel (aus sb-v2). Ein Command mit Aliasen; name:, length:
 * und trigger: kommen ueber Params. Aenderungen greifen sofort (der Phrasen-Speicher laedt neu).
 */
export default declare({
	Name: "banphrases",
	Aliases: ["addbp", "caddbp", "delbp", "cdelbp", "removephrase", "delphrase", "editbp", "ceditbp", "phrases", "listphrases", "listbp"],
	Cooldown: 3000,
	Description: "Create, delete and list ban phrases — global or per channel.",
	Usage: "addbp trigger:<phrase|/regex/flags> name:\"reason\" [--ignorevip] [--ignoresub] [--escalate] [length:seconds] | caddbp <channel> <phrase> name:\"reason\" [--regex] [--escalate] … | delbp <name|id> | cdelbp <channel> <phrase|id> | removephrase <phrase|id> | editbp <id|name|phrase> … | ceditbp <channel> <id|phrase> … | phrases",
	// Loeschen/Zuruecksetzen nur nach zweiter Bestaetigung (ninou2, 06.10.2026)
	Flags: ["owner", "confirm"],
	Params: [
		{ name: "trigger", type: "string" },
		{ name: "name", type: "string" },
		{ name: "length", type: "number" },
		{ name: "ignorevip", type: "boolean" },
		{ name: "ignoresub", type: "boolean" },
		{ name: "escalate", type: "boolean" },
		{ name: "active", type: "boolean" },
		{ name: "online", type: "boolean" },
		{ name: "offline", type: "boolean" },
		{ name: "incremental", type: "boolean" },
		{ name: "multiplier", type: "number" },
		{ name: "silent", type: "boolean" },
		{ name: "keywords", type: "string" }
	],
	Whitelist_Response: null,
	Code: async function banphrases (context, ...rawArgs) {
		const display = context.displayName;
		const mode = context.invocation;
		const { flags, rest } = extractFlags(rawArgs);
		const p = context.params;

		const resolveChannel = (name: string | undefined) => {
			const channelName = (name ?? "").replace(/^#+/, "").toLowerCase();
			return { channelName, channel: sb.Channel.get(channelName, sb.Platform.get("twitch")) };
		};

		// Auflisten (sb-v2: JSON im Format der Dashboard-Exporte)
		if (mode === "banphrases" || mode === "phrases" || mode === "listphrases" || mode === "listbp") {
			const list = sb.modules.moderation.phrases.getGlobal();
			if (list.length === 0) {
				return { reply: `@${display}, No phrases configured` };
			}

			const json = list.map(i => {
				const escaped = i.Phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
				const triggerBody = (i.Is_Regex) ? i.Phrase : `\\b${escaped}\\b`;
				return {
					id: i.UUID,
					name: i.Reason || i.Phrase,
					active: i.Active,
					trigger: `/${triggerBody}/${i.Regex_Flags || "i"}`,
					triggerCount: i.Trigger_Count,
					titleKeywords: i.Title_Keywords,
					online: i.Online,
					offline: i.Offline,
					length: i.Duration ?? -1,
					incremental: i.Incremental || i.Escalate,
					multiplier: i.Multiplier,
					silent: i.Silent,
					vipImmunity: i.Ignore_VIP,
					subImmunity: i.Ignore_Sub,
					createdAt: new Date(i.Created.valueOf()).toISOString(),
					channelId: "0"
				};
			});

			const url = await uploadToHaste(JSON.stringify(json, null, 2));
			return { reply: `@${display}, ${list.length} phrase(s): ${url}` };
		}

		// Global anlegen
		if (mode === "addbp") {
			const trigger = parseTrigger(p.trigger);
			if (!trigger) {
				return { reply: `@${display}, Usage: addbp trigger:<phrase|/regex/flags> name:"reason" [--ignorevip] [--ignoresub] [--escalate] [length:-1]` };
			}

			const error = reasonError(sb.modules.moderation.phrases.getGlobal(), trigger.phrase, p.name);
			if (error) {
				return { reply: `@${display}, ${error} — add name:"reason".` };
			}

			const uuid = await sb.modules.moderation.phrases.addPhrase({}, {
				...trigger,
				...addOptions(flags, p),
				addedBy: context.user.Name
			});

			return { reply: `@${display}, banphrase created successfully. (ID: ${uuid})` };
		}

		// Channel anlegen
		if (mode === "caddbp") {
			const [channelRaw, ...phraseWords] = rest;
			const phrase = phraseWords.join(" ").trim();
			if (!channelRaw || !phrase) {
				return { reply: `@${display}, Usage: caddbp <channel> <phrase> name:"reason" [--regex] [--ignorevip] [--ignoresub] [length:-1]` };
			}

			const { channel, channelName } = resolveChannel(channelRaw);
			if (!channel) {
				return { reply: `@${display}, I'm not in #${channelName}.` };
			}

			const error = reasonError(sb.modules.moderation.phrases.getChannelPhrases(channel.ID), phrase, p.name);
			if (error) {
				return { reply: `@${display}, ${error} — add name:"reason".` };
			}

			const uuid = await sb.modules.moderation.phrases.addPhrase({ channel: channel.ID }, {
				phrase,
				isRegex: flags.has("regex"),
				regexFlags: "i",
				...addOptions(flags, p),
				addedBy: context.user.Name
			});

			return { reply: `@${display}, phrase added to #${channel.Name}: "${phrase}" (ID: ${uuid})` };
		}

		// Aendern (global / Channel)
		if (mode === "editbp" || mode === "ceditbp") {
			const isChannel = (mode === "ceditbp");
			const channelRaw = (isChannel) ? rest.shift() : undefined;
			const key = rest.join(" ").trim();
			if (!key || (isChannel && !channelRaw)) {
				return { reply: `@${display}, Usage: ${editUsage(isChannel)}` };
			}

			const changes: PhraseChanges = {};
			const trigger = parseTrigger(p.trigger);
			if (trigger) {
				Object.assign(changes, { phrase: trigger.phrase, isRegex: trigger.isRegex, regexFlags: trigger.regexFlags });
			}
			if (p.name !== undefined) changes.name = p.name;
			if (p.length !== undefined) changes.duration = parseLength(p.length);
			if (p.ignorevip !== undefined) changes.ignoreVip = p.ignorevip;
			if (p.ignoresub !== undefined) changes.ignoreSub = p.ignoresub;
			if (p.escalate !== undefined) changes.escalate = p.escalate;
			Object.assign(changes, {
				...((p.active !== undefined) ? { active: p.active } : {}),
				...((p.online !== undefined) ? { online: p.online } : {}),
				...((p.offline !== undefined) ? { offline: p.offline } : {}),
				...((p.incremental !== undefined) ? { incremental: p.incremental } : {}),
				...((p.multiplier !== undefined) ? { multiplier: Math.min(Math.max(p.multiplier, 1), 10) } : {}),
				...((p.silent !== undefined) ? { silent: p.silent } : {}),
				...((p.keywords !== undefined) ? { titleKeywords: parseKeywordList(p.keywords) } : {})
			});

			const fields = sb.modules.moderation.phrases.changedFields(changes);
			if (fields.length === 0) {
				return { reply: `@${display}, nothing to change — give at least one of trigger:, name:, length:, ignorevip:, ignoresub:, escalate:, active:, online:, offline:, incremental:, multiplier:, silent:, keywords:.` };
			}

			let list = sb.modules.moderation.phrases.getGlobal();
			let where = "";
			if (isChannel) {
				const { channel, channelName } = resolveChannel(channelRaw);
				if (!channel) {
					return { reply: `@${display}, I'm not in #${channelName}.` };
				}

				list = sb.modules.moderation.phrases.getChannelPhrases(channel.ID);
				where = ` in #${channel.Name}`;
			}

			const result = await sb.modules.moderation.phrases.updatePhrase(list, key, changes);
			if (!result.ok) {
				const why = {
					notfound: `no banphrase found for "${key}"`,
					ambiguous: `"${key}" matches more than one banphrase — use the ID`,
					duplicate: "a banphrase with that trigger already exists"
				}[result.reason];

				return { reply: `@${display}, ${why}${where}.` };
			}

			return { reply: `@${display}, banphrase updated${where}: ${fields.join(", ")}. (ID: ${result.uuid})` };
		}

		// Global loeschen (nach Name oder ID)
		if (mode === "delbp") {
			const name = rest.join(" ").trim();
			if (!name) {
				return { reply: `@${display}, Usage: delbp <name|id>` };
			}

			const { phrase: found, error } = pickOne(sb.modules.moderation.phrases.getGlobal(), name);
			if (!found) {
				return { reply: `@${display}, ${error ?? `No banphrase found with name or ID "${name}"`}.` };
			}

			await sb.modules.moderation.phrases.removePhrase(found);
			return { reply: `@${display}, banphrase "${name}" deleted. (ID: ${found.UUID})` };
		}

		// Channel loeschen
		if (mode === "cdelbp") {
			const [channelRaw, ...phraseWords] = rest;
			const phrase = phraseWords.join(" ").trim();
			if (!channelRaw || !phrase) {
				return { reply: `@${display}, Usage: cdelbp <channel> <phrase|id>` };
			}

			const { channel, channelName } = resolveChannel(channelRaw);
			if (!channel) {
				return { reply: `@${display}, Phrase not found in #${channelName}.` };
			}

			const { phrase: found, error } = pickOne(sb.modules.moderation.phrases.getChannelPhrases(channel.ID), phrase);
			if (!found) {
				return { reply: `@${display}, ${error ?? "Phrase not found"} in #${channel.Name}.` };
			}

			await sb.modules.moderation.phrases.removePhrase(found);
			return { reply: `@${display}, phrase removed from #${channel.Name}: "${found.Phrase}" (ID: ${found.UUID})` };
		}

		// Global loeschen (nach Wortlaut oder ID): removephrase / delphrase
		const phrase = rest.join(" ").trim();
		if (!phrase) {
			return { reply: `@${display}, Usage: removephrase <phrase|id>` };
		}

		const { phrase: found, error } = pickOne(sb.modules.moderation.phrases.getGlobal(), phrase);
		if (!found) {
			return { reply: `@${display}, ${(error) ? `${error}.` : "Phrase not found!"}` };
		}

		await sb.modules.moderation.phrases.removePhrase(found);
		return { reply: `@${display}, Phrase removed! (ID: ${found.UUID})` };
	},
	Dynamic_Description: null
});
