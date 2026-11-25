/**
 * Wer darf welchen Channel betreten/verlassen: Bot-Administratoren jeden, alle anderen nur ihren eigenen (Channel = ihr Name).
 * Vorher reichte Mod/Streamer im Chat, in dem getippt wurde - so konnte jeder Streamer den Bot aus fremden Channels werfen
 * (alexmoderat, 25.11.2026: "Ja, beschraenken").
 */
export const canJoinOrPart = (userName: string, target: string, administrator: boolean) => (
	administrator || userName.toLowerCase() === target.toLowerCase()
);
