CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_Streak_Day` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Day` CHAR(10) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'UTC-Kalendertag YYYY-MM-DD, bewusst Text (kein Zeitzonen-Verschieben)',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'zuletzt bekannter Name, nie Schluessel',
	PRIMARY KEY (`User_ID`, `Day`) USING BTREE
)
COMMENT='Tage, an denen ein Channel live war (!streamerstreak, !daysstreamed, !lastlive)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
