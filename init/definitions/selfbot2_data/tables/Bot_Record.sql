CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Bot_Record` (
	`Name` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Value` INT(10) UNSIGNED NOT NULL,
	`Achieved` DATETIME(3) NOT NULL,
	`Channels` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'JSON: Logins (live_channels) bzw. {login, viewers} (live_viewers) beim Rekord',
	PRIMARY KEY (`Name`) USING BTREE
)
COMMENT='Bot-weite Rekorde, z. B. live_channels (Cron live-record)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
