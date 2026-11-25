import { Filter } from "../classes/filter.ts";
import { isGlobalUserBlock, matchesUser } from "../utils/blocked-users.ts";

/** Der Sperr-Filter des Users (mit Reason) oder null */
export const getUserBlock = async (who: { login?: string | null; twitchId?: string | null; }) => {
	for (const filter of Filter.data.values()) {
		if (!isGlobalUserBlock(filter)) {
			continue;
		}

		const user = await sb.User.get(filter.User_Alias as number);
		if (user && matchesUser(user, who)) {
			return { reason: filter.Reason };
		}
	}

	return null;
};

export const isBlockedUser = async (who: { login?: string | null; twitchId?: string | null; }) => (await getUserBlock(who)) !== null;
