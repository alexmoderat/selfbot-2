CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Tweet_Notify` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Channel` INT(10) UNSIGNED NOT NULL COMMENT 'Hier wird gepostet (der eigene Channel der Person)',
	`Account` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'X/Twitter-Handle, klein',
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Message` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Eigener Zusatztext',
	`Times` TINYINT(3) UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Wie oft gepostet, 1-5',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Enabled` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Schalter im Dashboard, 0 = meldet nicht',
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `Channel_Account_User` (`Channel`, `Account`, `User_Alias`) USING BTREE,
	INDEX `Account` (`Account`) USING BTREE,
	CONSTRAINT `FK_Tweet_Notify_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Tweet_Notify_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='tweetnotify: User wird im eigenen Channel angepingt, wenn ein X/Twitter-Account twittert'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
