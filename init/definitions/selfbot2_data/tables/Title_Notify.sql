CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Title_Notify` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Streamer_ID` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Streamer_Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Message` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Eigener Zusatztext',
	`Times` TINYINT(3) UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Wie oft gepostet, 1-5',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Enabled` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Schalter im Dashboard, 0 = meldet nicht',
	PRIMARY KEY (`Channel`, `Streamer_ID`, `User_Alias`) USING BTREE,
	INDEX `Streamer_ID` (`Streamer_ID`) USING BTREE,
	CONSTRAINT `FK_Title_Notify_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Title_Notify_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='titlenotify: User wird im Channel angepingt, wenn ein Streamer den Titel aendert'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
