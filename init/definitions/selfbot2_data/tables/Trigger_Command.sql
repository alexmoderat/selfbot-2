CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Trigger_Command` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`UUID` CHAR(36) NOT NULL COLLATE 'ascii_general_ci',
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Pattern` VARCHAR(500) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Regex (Text-Trigger werden beim Anlegen escaped)',
	`Response` TEXT NOT NULL COLLATE 'utf8mb4_general_ci',
	`Cooldown` INT(10) UNSIGNED NOT NULL DEFAULT 5 COMMENT 'Sekunden',
	`Mod_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Online_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Offline_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Reply` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Whitelist` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'JSON-Liste von Twitch-User-IDs',
	`Global_Cooldown` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0 COMMENT '1 = ein Cooldown fuer alle statt pro User',
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `UUID` (`UUID`) USING BTREE,
	INDEX `Channel` (`Channel`) USING BTREE,
	CONSTRAINT `FK_Trigger_Command_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Trigger-Commands: Muster im Chat loesen eine Antwort aus (!addcmd)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
