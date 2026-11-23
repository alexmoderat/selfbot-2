CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Raid_Subscriber` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Channel`, `User_Alias`) USING BTREE,
	CONSTRAINT `FK_Raid_Subscriber_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Raid_Subscriber_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='subraid: Ping, wenn ein Raid-Event (Ankuendigungs-Bot) startet'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
