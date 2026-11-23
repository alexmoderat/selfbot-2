CREATE TABLE IF NOT EXISTS `selfbot2_core`.`User_Alias` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Twitch_ID` VARCHAR(64) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Started_Using` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `Name` (`Name`) USING BTREE,
	UNIQUE INDEX `Twitch_ID` (`Twitch_ID`) USING BTREE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
