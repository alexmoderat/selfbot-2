// Legt die Schemas und Tabellen an (Supibot nutzt dafuer supi-db-init, hier reicht ein schlanker Ablauf).
// Idempotent: alle Definitionen nutzen CREATE ... IF NOT EXISTS.
import { readFileSync } from "node:fs";
import { Query } from "supi-core";

const SCHEMAS = ["selfbot2_core", "selfbot2_data", "selfbot2_chat_line"] as const;

// Reihenfolge wegen Fremdschluesseln
const DEFINITIONS = [
	"selfbot2_core/tables/Channel",
	"selfbot2_core/tables/User_Alias",
	"selfbot2_core/tables/User_Alias_Data",
	"selfbot2_core/tables/Channel_Data",
	"selfbot2_core/tables/Channel_Chat_Module",
	"selfbot2_core/tables/Command_Execution",
	"selfbot2_core/tables/Error",
	"selfbot2_core/tables/AFK",
	"selfbot2_core/tables/Reminder",
	"selfbot2_core/tables/Reminder_History",
	"selfbot2_core/tables/Banphrase",
	"selfbot2_core/tables/Filter",
	"selfbot2_data/tables/Moderation_Preset",
	"selfbot2_data/tables/Moderation_Phrase",
	"selfbot2_data/tables/Moderation_Preset_Channel",
	"selfbot2_data/tables/Moderation_Phrase_Hit",
	"selfbot2_data/tables/Moderation_Ban_Log",
	"selfbot2_data/tables/Autoban_Log",
	"selfbot2_data/tables/First_Message_Sighting",
	"selfbot2_data/tables/Custom_Command",
	"selfbot2_data/tables/Trigger_Command",
	"selfbot2_data/tables/Raid_Subscriber",
	"selfbot2_data/tables/Message_Meta_User_Alias",
	"selfbot2_data/tables/Channel_Timer",
	"selfbot2_data/tables/Stream_Hash_Log",
	"selfbot2_data/tables/Fake_Live_Watch",
	"selfbot2_data/tables/Watchlist",
	"selfbot2_data/tables/Watch_Alert",
	"selfbot2_data/tables/Tweet_Notify",
	"selfbot2_data/tables/Suggestion",
	"selfbot2_data/tables/Notify_Live",
	"selfbot2_data/tables/Notify_Ban",
	"selfbot2_data/tables/Notify_Stream_State",
	"selfbot2_data/tables/Notify_Game_Change",
	"selfbot2_data/tables/Title_Notify",
	"selfbot2_data/tables/Title_Notify_Optout",
	"selfbot2_data/tables/Notify_Use",
	"selfbot2_data/tables/Bot_Record",
	"selfbot2_data/tables/Category_Day_Range",
	"selfbot2_data/tables/Category_Hours_First_Seen",
	"selfbot2_data/tables/Category_Hours_Month",
	"selfbot2_data/tables/Peak_Viewers",
	"selfbot2_data/tables/Raid_Received",
	"selfbot2_data/tables/Streak_Extra_Channel",
	"selfbot2_data/tables/Stream_Game_Change",
	"selfbot2_data/tables/Stream_Hours_First_Seen",
	"selfbot2_data/tables/Stream_Hours_Month",
	"selfbot2_data/tables/Stream_Last_Start",
	"selfbot2_data/tables/Stream_Log",
	"selfbot2_data/tables/Stream_State",
	"selfbot2_data/tables/Stream_Streak_Day",
	"selfbot2_data/tables/Watch_Streak",
	"selfbot2_data/tables/Watchtime",
	"selfbot2_data/tables/Event_Subscription",
	"selfbot2_data/tables/Justlog_Extra",
	"selfbot2_data/tables/User_Token",
	"selfbot2_data/tables/Role_Crawl_Channel",
	"selfbot2_data/tables/Role_Entry",
	"selfbot2_data/tables/Spam_Domain"
] as const;

const { MARIA_USER, MARIA_PASSWORD, MARIA_HOST } = process.env;
if (!MARIA_USER || !MARIA_PASSWORD || !MARIA_HOST) {
	throw new Error("Missing database connection configuration");
}

const query = new Query({
	user: MARIA_USER,
	password: MARIA_PASSWORD,
	host: MARIA_HOST,
	connectionLimit: 1
});

for (const schema of SCHEMAS) {
	await query.raw(`CREATE DATABASE IF NOT EXISTS \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`);
}

let created = 0;
for (const name of DEFINITIONS) {
	const sql = readFileSync(new URL(`./definitions/${name}.sql`, import.meta.url), "utf8");
	await query.raw(sql);
	console.log(`${name.includes("/triggers/") ? "Trigger" : "Table"} ${name.replace(/\/(tables|triggers)\//, ".")} ensured`);
	created++;
}

console.log(`${created} objects ensured`);
process.exit(0);
