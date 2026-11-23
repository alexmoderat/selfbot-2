CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Watchtime` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Username` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Minutes` INT(10) UNSIGNED NOT NULL DEFAULT 0 COMMENT 'nur waehrend der Stream laeuft',
	`Offline_Minutes` INT(10) UNSIGNED NOT NULL DEFAULT 0 COMMENT 'im Chat, waehrend der Channel offline ist',
	`Last_Seen` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Channel`, `User_ID`) USING BTREE,
	INDEX `Channel_Username` (`Channel`, `Username`) USING BTREE,
	CONSTRAINT `FK_Watchtime_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Watchtime pro Channel und Zuschauer (Cron watchtime, alle 5 Minuten aus der Chatterliste)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
