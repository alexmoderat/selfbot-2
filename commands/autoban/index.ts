import { randomUUID } from "node:crypto";
import { declare } from "../../classes/command.ts";
import { formatAutobanChange, lastAutobanChange, setAutobanSwitch } from "../../singletons/autoban-log.ts";
import type { ChannelDataProperty } from "../../classes/custom-data-properties.ts";

/**
 * Schaltet die Autoban-Mechanismen pro Channel an oder aus (aus sb-v2). Ohne Unterbefehl gilt der Promo-Check.
 * "all" ist der Gesamtschalter: unterdrueckt jeden Ban/Timeout mit automatischem Grund (siehe banUser()).
 * promo/agecheck (join-check) und spam (low-trust) wirken, sobald die Module in Block 3 dazukommen.
 */
const FEATURES = {
	promo: { label: "promo autoban", property: "autobanPromoDisabled" },
	agecheck: { label: "account age check", property: "autobanAgecheckDisabled" },
	all: { label: "all autobans", property: "autobanDisabled" },
	spam: { label: "spam autoban", property: "autobanSpamDisabled" }
} as const satisfies Record<string, { label: string; property: ChannelDataProperty & `autoban${string}Disabled` | "autobanDisabled"; }>;

const ACTIONS = new Set(["enable", "disable", "status"]);

export default declare({
	Name: "autoban",
	Aliases: null,
	Cooldown: 3000,
	Description: "Toggle the per-channel autoban mechanisms: promo, agecheck, spam — or all of them at once (all).",
	Usage: "autoban <enable|disable|status> [channel:name] | autoban <agecheck|spam|all> <enable|disable|status> [channel:name]",
	Flags: ["owner"],
	Params: [{ name: "channel", type: "string" }],
	Whitelist_Response: null,
	Code: async function autoban (context, arg1, arg2, arg3) {
		const display = context.displayName;
		const usage = `${context.usedPrefix}${context.invocation}`;
		const first = arg1?.toLowerCase();
		const isFeature = Boolean(first && first in FEATURES);
		const feature = (isFeature) ? first as keyof typeof FEATURES : "promo";
		const action = ((isFeature) ? arg2 : arg1)?.toLowerCase();

		if (!action || !ACTIONS.has(action)) {
			return { reply: `@${display}, Usage: ${usage} <enable|disable|status> [channel:name] | ${usage} <agecheck|spam|all> <enable|disable|status> [channel:name]` };
		}

		// Channel als channel:name oder als nacktes Wort dahinter (beides gab es im alten Command)
		const bare = (isFeature) ? arg3 : arg2;
		const name = String(context.params.channel ?? bare ?? context.channel?.Name ?? "").replace(/^#+/, "").toLowerCase();
		const channel = sb.Channel.get(name, sb.Platform.get("twitch"));
		if (!channel) {
			return { reply: `@${display}, I'm not in #${name}.` };
		}

		const spec = FEATURES[feature];
		if (action === "status") {
			const off = (await channel.getDataProperty(spec.property)) === true;
			const change = formatAutobanChange(await lastAutobanChange(channel, spec.property));
			return { reply: `@${display}, ${spec.label} in #${channel.Name}: ${(off) ? "disabled" : "enabled"} (${change}).` };
		}

		const disable = (action === "disable");
		await setAutobanSwitch(channel, spec.property, disable, context.user.Name, "command");
		return { reply: `@${display}, ${spec.label} ${(disable) ? "disabled" : "enabled"} in #${channel.Name}. (ID: ${randomUUID()})` };
	},
	Dynamic_Description: null
});
