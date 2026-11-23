CREATE TABLE IF NOT EXISTS `selfbot2_data`.`First_Message_Sighting` (
	`ID` BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Normalized_Text` VARCHAR(500) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Kategorie-Praefix + normalisierter Text bzw. Domain ("fm::", "vb::", "dc::", "sm::")',
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Seen_At` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Text_Seen` (`Normalized_Text`(191), `Seen_At`) USING BTREE,
	INDEX `Text_User_Seen` (`Normalized_Text`(191), `User_ID`, `Seen_At`) USING BTREE,
	INDEX `Seen_At` (`Seen_At`) USING BTREE
)
COMMENT='Erstnachrichten fuer die Bot-Netz-Erkennung (nur Channels des Bots, Fenster 10 min, Cron raeumt auf)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
