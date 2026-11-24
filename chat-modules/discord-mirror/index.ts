import { defineChatModule } from "../../classes/chat-module.ts";
import { parseTopic } from "../../singletons/pubsub.ts";
import { sendToDiscord } from "../../singletons/moderation.ts";

const MAX_LENGTH = 1800;

/**
 * Spiegelt rohe Hermes-Nachrichten in den Discord-Mod-Log (aus sb-v2), Format wie gehabt:
 * **[topic-prefix]** `channel` + JSON im Codeblock. Ohne DISCORD_MODLOG_WEBHOOK passiert nichts.
 */
export default defineChatModule({
	name: "discord-mirror",
	description: "Mirrors raw PubSub messages into the Discord mod log webhook.",
	scope: "global",
	handlers: {
		raw: (context) => {
			const raw = (typeof context.payload === "string") ? context.payload : JSON.stringify(context.payload);
			// viewcount kam sekuendlich und stand nie im Discord - das bleibt so
			if ((context.payload as { type?: string; } | null)?.type === "viewcount") {
				return;
			}

			const prefix = parseTopic(context.topic).prefix;
			const name = context.channel?.Name ?? context.broadcasterId;
			const short = (raw.length > MAX_LENGTH) ? `${raw.slice(0, MAX_LENGTH)}…` : raw;
			void sendToDiscord(`**[${prefix}]** \`${name}\`\n\`\`\`json\n${short}\n\`\`\``);
		}
	}
});
