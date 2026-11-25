import { Filter } from "../classes/filter.ts";
import { banBlockReason } from "../utils/ban-block.ts";
import { isGlobalUserBlock } from "../utils/blocked-users.ts";

/** Markiert in Filter.Notes die Sperren, die ein Entbannen wieder aufheben darf */
const MARKER = "auto:ban-block";

export const blockBannedUser = async (login: string, twitchId: string | null, reason: string, selfName: string) => {
	const user = await sb.User.getOrCreate(login, (twitchId) ? { twitchId } : {});
	if ((await user.getDataProperty("administrator")) === true) {
		console.log(`[ban-block] ${user.Name} ist Administrator, keine Sperre`);
		return false;
	}
	else if ([...Filter.data.values()].some(i => i.User_Alias === user.ID && isGlobalUserBlock(i))) {
		return false;
	}

	const owner = await sb.User.getOrCreate(selfName);
	const filter = await Filter.create({ User_Alias: user.ID, Type: "Blacklist", Response: "Reason", Reason: banBlockReason(reason), Issued_By: owner.ID });
	await core.Query.raw(`UPDATE selfbot2_core.Filter SET Notes = '${MARKER}' WHERE ID = ${Number(filter.ID)}`);
	console.log(`[ban-block] ${user.Name} fuer den Bot gesperrt (Filter ${filter.ID})`);
	return true;
};

export const unblockUnbannedUser = async (login: string) => {
	const user = await sb.User.get(login);
	if (!user) {
		return false;
	}

	const rows = await core.Query.raw(`SELECT ID FROM selfbot2_core.Filter WHERE User_Alias = ${Number(user.ID)} AND Notes = '${MARKER}' AND Active = 1`) as { ID: number; }[];
	let lifted = false;
	for (const row of rows) {
		const filter = Filter.get(Number(row.ID));
		if (filter?.Active) {
			await filter.toggle();
			lifted = true;
			console.log(`[ban-block] Sperre fuer ${user.Name} aufgehoben (Filter ${filter.ID})`);
		}
	}

	return lifted;
};
