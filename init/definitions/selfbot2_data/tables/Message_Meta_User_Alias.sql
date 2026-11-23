CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Message_Meta_User_Alias` (
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Message_Count` INT(10) UNSIGNED NOT NULL DEFAULT 1,
	`First_Message_Text` VARCHAR(2000) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`First_Message_Posted` DATETIME(3) NULL DEFAULT NULL,
	`Last_Message_Text` VARCHAR(2000) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Last_Message_Posted` DATETIME(3) NULL DEFAULT NULL,
	PRIMARY KEY (`User_Alias`, `Channel`) USING BTREE,
	INDEX `Last_Seen_Lookup` (`User_Alias`, `Last_Message_Posted`) USING BTREE,
	INDEX `Top_Chatters_in_Channel_Lookup` (`Channel`, `Message_Count`) USING BTREE,
	CONSTRAINT `FK_Message_Meta_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Message_Meta_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Wie Supibots chat_data.Message_Meta_User_Alias: Nachrichtenzahl, erste und letzte Nachricht je User und Channel'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
