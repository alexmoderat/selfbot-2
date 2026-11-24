import { defineChatModule } from "../../classes/chat-module.ts";
import { parseTopic } from "../../singletons/pubsub.ts";

/** Rohe Hermes-Events in einen Ringpuffer fuer die Statusseite (aus sb-v2) */
export default defineChatModule({
	name: "event-feed-capture",
	description: "Collects raw PubSub events for the status page.",
	scope: "global",
	handlers: {
		raw: (context) => {
			// viewcount kommt sekuendlich und wuerde den Puffer sofort fluten
			if ((context.payload as { type?: string; } | null)?.type === "viewcount") {
				return;
			}

			sb.modules.eventFeed.push({
				ts: Date.now(),
				prefix: parseTopic(context.topic).prefix,
				channel: context.channel?.Name ?? context.broadcasterId,
				payload: context.payload
			});
		}
	}
});
