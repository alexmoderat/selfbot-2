CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Peak_Viewers` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Broadcaster',
	`Year` SMALLINT(5) UNSIGNED NOT NULL,
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Viewers` INT(10) UNSIGNED NOT NULL DEFAULT 0,
	`Seen_At` DATETIME(3) NOT NULL,
	PRIMARY KEY (`User_ID`, `Year`) USING BTREE
)
COMMENT='Hoechste Zuschauerzahl je Channel und Jahr (Modul peak-viewers, !peak)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
