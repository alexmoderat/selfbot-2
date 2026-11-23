CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Filter` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`User_Alias` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Channel` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Command` VARCHAR(50) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Platform` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Invocation` VARCHAR(50) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Bestimmter Aufruf eines Commands - immer zusammen mit Command',
	`Type` ENUM('Blacklist','Whitelist','Opt-out','Block','Unping','Unmention','Cooldown','Flags','Offline-only','Online-only','Arguments','Reminder-prevention') NOT NULL DEFAULT 'Blacklist' COLLATE 'utf8mb4_general_ci',
	`Blocked_User` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Data` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Active` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1,
	`Response` ENUM('None','Auto','Reason') NOT NULL DEFAULT 'None' COLLATE 'utf8mb4_general_ci' COMMENT 'Antwort bei Sperre: keine, automatisch oder der Text aus Reason',
	`Reason` VARCHAR(500) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Issued_By` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Changed` DATETIME(3) NULL DEFAULT NULL ON UPDATE current_timestamp(3),
	`Notes` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Filter_Command` (`Command`) USING BTREE,
	INDEX `Active_Lookup` (`Active`) USING BTREE,
	CONSTRAINT `FK_Filter_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Filter_User_Alias` FOREIGN KEY (`User_Alias`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Filter_Blocked_User` FOREIGN KEY (`Blocked_User`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Filter_Issued_By` FOREIGN KEY (`Issued_By`) REFERENCES `selfbot2_core`.`User_Alias` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Supibots Filter: sperrt Kombinationen aus User/Channel/Command (Blacklist, Online-/Offline-only, Cooldown, Arguments, ...)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
