CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Event_Subscription` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Channel` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Platform` INT(10) UNSIGNED NOT NULL,
	`Type` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Data` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	`Flags` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	`Active` TINYINT(1) UNSIGNED NOT NULL DEFAULT '1',
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Last_Edit` DATETIME(3) NULL DEFAULT NULL ON UPDATE current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `User_Alias_Event` (`User_Alias`, `Type`) USING BTREE,
	INDEX `FK_Event_Subscription_Channel` (`Channel`) USING BTREE,
	CONSTRAINT `FK_Event_Subscription_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Event_Subscription_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Supibots subscribe (Block 8: nur Ereignis "Channel live")'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
