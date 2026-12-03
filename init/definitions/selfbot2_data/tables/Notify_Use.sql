CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Notify_Use` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Kind` ENUM('live','title','tweet') NOT NULL,
	`Channel` INT(10) UNSIGNED NOT NULL,
	`User_Alias` INT(10) UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 bei live (gilt fuer den Channel)',
	`Target` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Streamer-ID bzw. X-Handle',
	`Used` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Detail` TEXT NULL DEFAULT NULL COMMENT 'Titel bzw. Tweet-Text zur Meldung',
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Entry` (`Kind`, `Channel`, `User_Alias`, `Target`, `Used`) USING BTREE,
	CONSTRAINT `FK_Notify_Use_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Je ausgeloeste Meldung eine Zeile (nicht je Wiederholung) - "uses" und Zeitliste im Dashboard'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
