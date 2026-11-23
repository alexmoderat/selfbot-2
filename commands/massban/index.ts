import { setTimeout as sleep } from "node:timers/promises";
import { declare } from "../../classes/command.ts";
import { formatAutoBanReason } from "../../utils/ban-reason.ts";

const BAN_DELAY = 650; // ~92 Bans/min, unter Twitchs 100/min
const LOOKUP_DELAY = 250;
const LOOKUP_CHUNK = 100; // Helix erlaubt 100 Logins je Anfrage

/** Paste-Links auf ihre Rohfassung umbiegen (aus sb-v2) */
export const toRawUrl = (url: string) => {
	if (url.includes("haste.zneix.eu")) {
		return `https://haste.zneix.eu/raw/${url.split("/").pop() ?? ""}`;
	}
	else if (!url.includes("haste")) {
		return url;
	}

	let raw = url.replace("/share/", "/raw/").replace(/\/$/, "");
	if (!raw.includes("/raw/")) {
		const id = raw.split("/").pop() ?? "";
		if (id) {
			raw = raw.replace(id, `raw/${id}`);
		}
	}

	return raw;
};

/** Bannt alle User einer Paste-Liste, optional in mehreren Channels (aus sb-v2) */
export default declare({
	Name: "massban",
	Aliases: ["m"],
	Cooldown: 3000,
	Description: "Bans every user from a paste list, optionally across several channels.",
	Usage: "massban <paste-url> [reason] [in:channel1,channel2]",
	Flags: ["owner"],
	Params: [{ name: "in", type: "string" }],
	Whitelist_Response: null,
	Code: async function massban (context, url, ...reasonWords) {
		const display = context.displayName;
		if (!url || !/haste|pastebin|paste/.test(url)) {
			return { reply: `@${display}, only paste links are accepted (haste/pastebin).` };
		}

		const targetChannels = (context.params.in)
			? context.params.in.split(",").map(i => i.trim().toLowerCase().replace("#", "")).filter(Boolean)
			: [context.channel?.Name].filter((i): i is string => Boolean(i));

		const customReason = reasonWords.join(" ").trim();
		const reason = formatAutoBanReason(customReason || "Mass ban", context.platform.selfName);
		console.warn(`[massban] von ${context.user.Name} | URL: ${url} | Grund: ${customReason || "—"} | Channels: ${targetChannels.join(", ")}`);

		// Liste laden
		const listResponse = await core.Got.get("Global")({ url: toRawUrl(url), responseType: "text" }).catch(() => null);
		if (!listResponse?.ok) {
			return { reply: `@${display}, could not load list: ${listResponse?.statusCode ?? "request failed"}` };
		}

		const usernames = String(listResponse.body).split("\n")
			.map(i => i.trim().toLowerCase())
			.filter(i => i.length > 0 && !i.startsWith("#"));

		if (usernames.length === 0) {
			return { reply: `@${display}, no users found in the list.` };
		}

		// User aufloesen (IDs brauchen keinen Lookup)
		let entries: { id: string; login: string; }[] = [];
		if (usernames.every(i => /^\d+$/.test(i))) {
			entries = usernames.map(id => ({ id, login: id }));
		}
		else {
			for (let i = 0; i < usernames.length; i += LOOKUP_CHUNK) {
				const chunk = usernames.slice(i, i + LOOKUP_CHUNK);
				const response = await core.Got.get("Helix")<{ data: { id: string; login: string; }[]; }>({
					url: "users",
					searchParams: new URLSearchParams(chunk.map(login => ["login", login]))
				});

				if (response.ok) {
					entries.push(...response.body.data.map(u => ({ id: u.id, login: u.login })));
				}
				else {
					console.warn(`[massban] Lookup-Fehler ${response.statusCode}`);
				}

				await sleep(LOOKUP_DELAY);
			}
		}

		// Zielchannels aufloesen
		const channels = [];
		for (const name of targetChannels) {
			const probe = await sb.modules.moderation.actions.resolveTarget(name, "0", "-");
			if (probe) {
				channels.push(name);
			}
			else {
				console.warn(`[massban] Channel ${name} nicht gefunden, uebersprungen`);
			}
		}

		if (channels.length === 0) {
			return { reply: `@${display}, no valid channels found.` };
		}

		await context.sendIntermediateMessage(
			`@${display}, ${entries.length}/${usernames.length} users resolved — banning in ${channels.length} channel(s). This will take about ${Math.ceil(entries.length * channels.length * BAN_DELAY / 60_000)} min.`
		);

		let banned = 0;
		let failed = 0;
		for (const entry of entries) {
			for (const channelName of channels) {
				const target = await sb.modules.moderation.actions.resolveTarget(channelName, entry.id, entry.login);
				const ok = (target) ? await sb.modules.moderation.actions.banUser(target, { reason, status: "MASSBAN" }) : false;
				if (ok) {
					banned++;
				}
				else {
					failed++;
				}

				await sleep(BAN_DELAY);
			}
		}

		return {
			reply: `@${display}, massban done — ${banned} bans, ${failed} failed (${entries.length} users × ${channels.length} channel(s)).`
		};
	},
	Dynamic_Description: null
});
