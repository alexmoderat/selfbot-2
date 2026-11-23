CREATE TABLE IF NOT EXISTS `selfbot_core`.`User_Alias_Kick` (
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Kick_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Kick_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`User_Alias`) USING BTREE,
	UNIQUE INDEX `Kick_ID` (`Kick_ID`) USING BTREE,
	CONSTRAINT `User_Alias_Kick_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
