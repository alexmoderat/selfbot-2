/**
 * Allgemeine Commands, die der Bot in jedem Channel als Custom Command fuehrt (seit 22.11.2026 im Live-Bot: !ll, !bw, !u, !wil ...,
 * mit Variablen wie {ll_*}, {u_*}, {live_list}). Sie stehen im Dashboard im eigenen Tab "General Commands" und nicht unter den eigenen
 * Custom Commands der Person (ninou2, 24.11.2026: "create a new tab for them").
 */
export const GENERAL_COMMANDS: ReadonlySet<string> = new Set([
	"!ll", "!lastlive", "!bw", "!botwebsite", "!u", "!user", "!whois", "!lookup", "!stalk", "!vs", "!viewerstreak",
	"!si", "!streaminfo", "!uptime", "!wil", "!wilb", "!wilbv", "!topgames", "!topstreams", "!bs"
]);

export const isGeneralCommand = (name: string) => GENERAL_COMMANDS.has(String(name).toLowerCase());
