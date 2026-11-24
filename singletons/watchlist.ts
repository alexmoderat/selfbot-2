import type { SupiDate } from "supi-core";

import type { Channel } from "../classes/channel.ts";

// Pro-Channel-Merkzettel verdaechtiger Chatter (Tabelle Watchlist), aus sb-v2s watchlist-Funktionen in
// src/services/database.ts - rein informativ, kein automatischer Ban. Twitchs eigenes "suspicious chatter"-Feature
// hat keine oeffentliche API.

export type WatchlistEntry = { Login: string; Reason: string | null; Added_By: string | null; Added: SupiDate; };

export const addToWatchlist = async (channel: Channel, login: string, reason: string | null, addedBy: string | null) => {
	const row = await core.Query.getRow("selfbot2_data", "Watchlist");
	await row.load({ Channel: channel.ID, Login: login.toLowerCase() }, true);
	if (!row.loaded) {
		row.setValues({ Channel: channel.ID, Login: login.toLowerCase() });
	}

	row.setValues({ Reason: reason, Added_By: addedBy });
	await row.save({ skipLoad: true });
};

/** true, wenn es einen Eintrag gab */
export const removeFromWatchlist = async (channel: Channel, login: string): Promise<boolean> => {
	const row = await core.Query.getRow("selfbot2_data", "Watchlist");
	await row.load({ Channel: channel.ID, Login: login.toLowerCase() }, true);
	if (!row.loaded) {
		return false;
	}

	await row.delete();
	return true;
};

export const getWatchlist = async (channel: Channel) => await core.Query.getRecordset<WatchlistEntry[]>(rs => rs
	.select("Login", "Reason", "Added_By", "Added")
	.from("selfbot2_data", "Watchlist")
	.where("Channel = %n", channel.ID)
	.orderBy("Added DESC")
);
