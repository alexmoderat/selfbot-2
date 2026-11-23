CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Moderation_Phrase_Hit` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Phrase` INT(10) UNSIGNED NULL DEFAULT NULL COMMENT 'NULL, wenn die Phrase inzwischen geloescht ist',
	`Phrase_Text` TEXT NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Wortlaut zum Zeitpunkt des Treffers (fuer !bpstats)',
	`Channel` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Hit` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Phrase` (`Phrase`) USING BTREE,
	CONSTRAINT `FK_Moderation_Phrase_Hit_Phrase` FOREIGN KEY (`Phrase`) REFERENCES `selfbot2_data`.`Moderation_Phrase` (`ID`) ON UPDATE CASCADE ON DELETE SET NULL
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
