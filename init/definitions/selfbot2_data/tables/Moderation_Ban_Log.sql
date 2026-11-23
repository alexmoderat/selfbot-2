CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Moderation_Ban_Log` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Username` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(64) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Type` ENUM('ban','timeout','warn') NOT NULL DEFAULT 'ban' COLLATE 'utf8mb4_general_ci',
	`Duration` INT(10) UNSIGNED NULL DEFAULT NULL COMMENT 'Sekunden bei Timeouts',
	`Reason` TEXT NOT NULL DEFAULT '' COLLATE 'utf8mb4_general_ci',
	`Status` VARCHAR(50) NOT NULL DEFAULT '' COLLATE 'utf8mb4_general_ci' COMMENT 'REGULAR, BAN EVADER, SUSPICIOUS, ...',
	`Mod_Name` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Wer gebannt hat (Bot oder Mod)',
	`Automated` TINYINT(1) UNSIGNED NOT NULL DEFAULT 0 COMMENT '1 = automatischer Ban des Bots (zaehlt fuer !autobans)',
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Channel_Name` (`Channel_Name`) USING BTREE,
	INDEX `Username` (`Username`) USING BTREE,
	INDEX `Automated` (`Automated`, `Channel_Name`) USING BTREE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
