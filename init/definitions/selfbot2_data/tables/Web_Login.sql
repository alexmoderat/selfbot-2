CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Web_Login` (
	`Token` CHAR(64) NOT NULL COLLATE 'utf8mb4_bin',
	`Username` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Display_Name` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Expires` BIGINT(20) UNSIGNED NOT NULL COMMENT 'ms seit Epoch',
	PRIMARY KEY (`Token`) USING BTREE,
	INDEX `Expires` (`Expires`) USING BTREE
)
COMMENT='Reiner Twitch-Login ohne Dashboard und ohne Bot-Beitritt (Cookie sblogin)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
