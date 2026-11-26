-- Einmalig: alten Rollen-Bestand (chat_data, Stand 24.10.2026) in die neuen Tabellen uebernehmen. chat_data bleibt unveraendert.
INSERT IGNORE INTO selfbot2_data.Role_Entry (Channel_Login, Role, User_Login, User_ID, Granted_At, First_Seen, Last_Seen)
SELECT LOWER(channel_login), role, LOWER(user_login), user_id, granted_at, COALESCE(first_seen, last_seen, NOW(3)), COALESCE(last_seen, first_seen, NOW(3))
FROM chat_data.roles_entries WHERE role IN ('mod', 'vip');

INSERT IGNORE INTO selfbot2_data.Role_Crawl_Channel (Login, Twitch_ID, Last_Crawled)
SELECT LOWER(login), broadcaster_id, last_crawled FROM chat_data.roles_channels;

INSERT IGNORE INTO selfbot2_data.Role_Crawl_Channel (Login, Last_Crawled)
SELECT Channel_Login, MAX(Last_Seen) FROM selfbot2_data.Role_Entry GROUP BY Channel_Login;
