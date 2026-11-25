/**
 * Bannt alexmoderat im eigenen Channel von Hand jemanden, wird die Person auch fuer den Bot gesperrt (alexmoderat,
 * 25.11.2026: "wenn ich bei mir jemandem banne das er auch vom bot gebannt wird"). Auto-Bans des Bots laufen unter
 * demselben Account und zaehlen nicht; Timeouts auch nicht. Entbannen im eigenen Channel hebt nur diese Sperre auf.
 */
type BanEvent = { action: string; targetUser: string; modName: string; reason: string; channelName: string; botTriggered: boolean; };

export const banBlockDecision = (event: BanEvent, selfName: string): "block" | "unblock" | null => {
	const self = selfName.toLowerCase();
	if (event.channelName.toLowerCase() !== self || event.targetUser.toLowerCase() === self || event.targetUser === "?") {
		return null;
	}
	else if (event.action === "unban") {
		return "unblock";
	}
	else if (event.action !== "ban" || event.modName.toLowerCase() !== self) {
		return null;
	}

	return (event.botTriggered || /automated (ban|by)/i.test(event.reason)) ? null : "block";
};

/** Wird der Person bei einem Befehl und auf der Website angezeigt */
export const banBlockReason = (reason: string) => (
	`You are blocked from this bot: ${reason.trim() || "banned in the bot owner's chat"}`.slice(0, 500)
);
