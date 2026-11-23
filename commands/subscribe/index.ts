import { listOrLink } from "../../utils/list-reply.ts";
import { declare } from "../../classes/command.ts";
import type { Channel } from "../../classes/channel.ts";

/**
 * Supibots commands/subscribe mit dem Ereignis "Channel live" (event-types/channel-live.ts): Whisper, wenn ein Channel
 * mit dem Bot live geht (Zustellung: chat-modules/live-detection). alexmoderat, 24.10.2026: "Beides" - sb-v2s notify
 * live bleibt daneben. Supibots weitere Ereignisse (Suggestion, Changelog, OSRS, YouTube, ...) sind nicht portiert.
 */
export const CHANNEL_LIVE_SUBSCRIPTION_TITLE = "Channel live";

type ChannelsSubData = { channels?: Channel["ID"][]; };
type SubscriptionRow = { ID: number; Data: string | null; Active: boolean; };

const EVENTS = [{ title: CHANNEL_LIVE_SUBSCRIPTION_TITLE, names: ["live", "online"] }];

export default declare({
	Name: "subscribe",
	Aliases: ["unsubscribe"],
	Cooldown: 5000,
	Description: "Subscribe or unsubscribe to events, such as a channel going live. Check the extended help for detailed info on each event.",
	Usage: "subscribe live (channels...) | unsubscribe live (channels...)",
	Flags: ["mention", "pipe"],
	Params: [],
	Whitelist_Response: null,
	Code: async function subscribe (context, type, ...args) {
		if (!type) {
			return {
				success: false,
				reply: "No event provided! Check the command's extended help for a list."
			};
		}

		const event = EVENTS.find(i => i.names.includes(type.toLowerCase()));
		if (!event) {
			return {
				success: false,
				reply: "Incorrect event provided! Check the extended command's help for a list."
			};
		}

		const { invocation } = context;
		const existing = await core.Query.getRecordset<SubscriptionRow | undefined>(rs => rs
			.select("ID", "Data", "Active")
			.from("selfbot2_data", "Event_Subscription")
			.where("User_Alias = %n", context.user.ID)
			.where("Type = %s", event.title)
			.limit(1)
			.single()
		);

		if (!existing && invocation === "unsubscribe") {
			return {
				success: false,
				reply: "You're not subscribed yet, and can't unsubscribe!"
			};
		}

		const data = JSON.parse(existing?.Data ?? "{}") as ChannelsSubData;
		data.channels = data.channels ?? [];

		const twitch = sb.Platform.getAsserted("twitch");
		const channels = args
			.map(i => sb.Channel.get(i.toLowerCase().replace(/^[@#]/, ""), twitch))
			.filter((i): i is Channel => i !== null && i.Mode !== "Inactive")
			.map(i => i.ID);

		const save = async (values: { Active: boolean; Data: string | null; }) => {
			const row = await core.Query.getRow("selfbot2_data", "Event_Subscription");
			if (existing) {
				await row.load(existing.ID);
			}
			else {
				row.setValues({ User_Alias: context.user.ID, Channel: null, Platform: context.platform.ID, Type: event.title });
			}
			row.setValues(values);
			await row.save({ skipLoad: true });
		};

		if (channels.length === 0) {
			if (invocation === "unsubscribe") {
				await save({ Active: false, Data: null });
				return {
					success: true,
					reply: "Successfully unsubscribed from all channels going live."
				};
			}
			else if (args.length === 0) {
				const channelList = data.channels.map(i => sb.Channel.get(i)?.Name ?? "").filter(Boolean);
				return {
					success: true,
					reply: (data.channels.length === 0)
						? "You're not subscribed to any channels."
						: `You're subscribed to these ${data.channels.length} channels: ${await listOrLink(channelList, "Live subscriptions")}`
				};
			}
			else {
				return {
					success: false,
					reply: "No proper channels provided! You can only subscribe to channels with the bot."
				};
			}
		}

		let response;
		const lengthBefore = data.channels.length;
		if (invocation === "subscribe") {
			data.channels = [...new Set([...data.channels, ...channels])];
			response = (data.channels.length > lengthBefore)
				? `Successfully subscribed to ${data.channels.length - lengthBefore} channels going live.`
				: "You did not subscribe to any new channels.";
		}
		else {
			data.channels = data.channels.filter(i => !channels.includes(i));
			response = (data.channels.length < lengthBefore)
				? `Successfully unsubscribed from ${lengthBefore - data.channels.length} channels going live.`
				: "You did not unsubscribe from any channels.";
		}

		await save({ Active: data.channels.length !== 0, Data: JSON.stringify(data, null, 4) });
		return {
			success: true,
			reply: response
		};
	},
	Dynamic_Description: (prefix) => [
		"Subscribes or unsubscribes your account from an event in the bot's database.",
		"",
		`<code>${prefix}subscribe live (channel) (channel2) ...</code>`,
		"When one of these channels (it must have the bot in it) goes live, you will be notified via a whisper.",
		"",
		`<code>${prefix}subscribe live</code>`,
		"Lists the channels you're subscribed to.",
		"",
		`<code>${prefix}unsubscribe live (channel)</code> / <code>${prefix}unsubscribe live</code>`,
		"Unsubscribes from the given channels, or from all of them."
	]
});
