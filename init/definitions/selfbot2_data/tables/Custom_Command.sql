CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Custom_Command` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`UUID` CHAR(36) NOT NULL COLLATE 'ascii_general_ci',
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'mit "!", z. B. "!discord"',
	`Response` TEXT NOT NULL COLLATE 'utf8mb4_general_ci',
	`Cooldown` INT(10) UNSIGNED NOT NULL DEFAULT 5 COMMENT 'Sekunden',
	`Mod_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Reply` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Online_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Offline_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Modified` DATETIME(3) NULL DEFAULT NULL,
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `Channel_Name` (`Channel`, `Name`) USING BTREE,
	UNIQUE INDEX `UUID` (`UUID`) USING BTREE,
	CONSTRAINT `FK_Custom_Command_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Eigene Chat-Commands pro Channel (!customcmd)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
