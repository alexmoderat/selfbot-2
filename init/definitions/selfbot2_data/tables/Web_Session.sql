CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Web_Session` (
	`Token` CHAR(64) NOT NULL COLLATE 'utf8mb4_bin',
	`Username` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(20) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Channel` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Display_Name` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Expires` BIGINT(20) UNSIGNED NOT NULL COMMENT 'ms seit Epoch',
	PRIMARY KEY (`Token`) USING BTREE,
	INDEX `Expires` (`Expires`) USING BTREE
)
COMMENT='Dashboard-Sitzungen (Cookie sbsession, 7 Tage)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
