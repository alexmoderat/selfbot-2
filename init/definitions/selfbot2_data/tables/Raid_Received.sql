CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Raid_Received` (
	`ID` BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Channel_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Raider_Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Raider_Display` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Viewer_Count` INT(10) UNSIGNED NOT NULL DEFAULT 0,
	`Seen_At` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Channel_ID` (`Channel_ID`, `Viewer_Count`) USING BTREE
)
COMMENT='Eingehende Raids (Modul raid-tracking, !raids)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
