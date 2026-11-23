// Legt die Schemas und Tabellen an (Supibot nutzt dafuer supi-db-init, hier reicht ein schlanker Ablauf).
// Idempotent: alle Definitionen nutzen CREATE ... IF NOT EXISTS.
import { readFileSync } from "node:fs";
import { Query } from "supi-core";

const SCHEMAS = ["selfbot_core", "selfbot_data", "selfbot_chat_line"] as const;

// Reihenfolge wegen Fremdschluesseln
const DEFINITIONS = [
	"selfbot_core/tables/Channel",
	"selfbot_core/tables/User_Alias",
	"selfbot_core/tables/User_Alias_Data",
	"selfbot_core/tables/User_Alias_Kick",
	"selfbot_core/tables/Channel_Data",
	"selfbot_core/tables/Channel_Chat_Module",
	"selfbot_core/tables/Command_Execution",
	"selfbot_core/tables/Error",
	"selfbot_core/tables/AFK",
	"selfbot_core/tables/Reminder",
	"selfbot_core/tables/Reminder_History",
	"selfbot_core/tables/Banphrase",
	"selfbot_core/tables/Filter",
	"selfbot_data/tables/Suggestion",
	"selfbot_data/tables/Moderation_Preset",
	"selfbot_data/tables/Moderation_Phrase",
	"selfbot_data/tables/Moderation_Preset_Channel",
	"selfbot_data/tables/Moderation_Phrase_Hit",
	"selfbot_data/tables/Moderation_Ban_Log",
	"selfbot_data/tables/Channel_Chatter",
	"selfbot_data/tables/Watchlist",
	"selfbot_data/tables/Watch_Alert",
	"selfbot_data/tables/Stream_Hash_Log",
	"selfbot_data/tables/Fake_Live_Watch",
	"selfbot_data/tables/Justlog_Extra",
	"selfbot_data/tables/Custom_Command",
	"selfbot_data/tables/Trigger_Command",
	"selfbot_data/tables/Channel_Timer",
	"selfbot_data/tables/Autoban_Log",
	"selfbot_data/tables/Message_Meta_User_Alias",
	"selfbot_data/tables/Watchtime",
	"selfbot_data/tables/Peak_Viewers",
	"selfbot_data/tables/Raid_Received",
	"selfbot_data/tables/Watch_Streak",
	"selfbot_data/tables/Stream_State",
	"selfbot_data/tables/Stream_Game_Change",
	"selfbot_data/tables/Bot_Record",
	"selfbot_data/tables/Stream_Streak_Day",
	"selfbot_data/tables/Stream_Last_Start",
	"selfbot_data/tables/Stream_Log",
	"selfbot_data/tables/Streak_Extra_Channel",
	"selfbot_data/tables/Stream_Hours_Month",
	"selfbot_data/tables/Stream_Hours_First_Seen",
	"selfbot_data/tables/Category_Hours_Month",
	"selfbot_data/tables/Category_Hours_First_Seen",
	"selfbot_data/tables/Category_Day_Range",
	"selfbot_data/tables/Notify_Live",
	"selfbot_data/tables/Notify_Ban",
	"selfbot_data/tables/Notify_Stream_State",
	"selfbot_data/tables/Notify_Game_Change",
	"selfbot_data/tables/Title_Notify",
	"selfbot_data/tables/Title_Notify_Optout",
	"selfbot_data/tables/Raid_Subscriber",
	"selfbot_data/tables/Event_Subscription",
	"selfbot_data/tables/User_Token",
	"selfbot_data/tables/Web_Session",
	"selfbot_data/tables/Web_Login",
	"selfbot_data/triggers/add_missing_first_message_data_after_insert"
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
