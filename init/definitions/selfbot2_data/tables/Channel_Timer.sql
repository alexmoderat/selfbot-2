CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Channel_Timer` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`UUID` CHAR(36) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'Die ersten 8 Zeichen sind der Name (name:1a026a85)',
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Message` TEXT NOT NULL COLLATE 'utf8mb4_general_ci',
	`Interval_Seconds` INT(10) UNSIGNED NOT NULL,
	`Online_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1,
	`Offline_Only` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0,
	`Live_Channel` INT(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Nur senden, wenn dieser andere Channel live ist (whenlive:)',
	`Sync_Group` VARCHAR(30) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Timer mit gleichem Namen teilen sich das Intervall (sync:)',
	`Enabled` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1,
	`Last_Sent` DATETIME(3) NULL DEFAULT NULL,
	`Created_By` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `UUID` (`UUID`) USING BTREE,
	INDEX `Channel` (`Channel`) USING BTREE,
	CONSTRAINT `FK_Channel_Timer_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Wiederkehrende Nachrichten pro Channel (addtimer)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
