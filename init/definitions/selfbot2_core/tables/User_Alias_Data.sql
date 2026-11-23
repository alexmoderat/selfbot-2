CREATE TABLE IF NOT EXISTS `selfbot2_core`.`User_Alias_Data` (
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Property` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Value` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin' COMMENT 'JSON-kodierter Wert',
	PRIMARY KEY (`User_Alias`, `Property`) USING BTREE,
	CONSTRAINT `FK_User_Alias_Data_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
