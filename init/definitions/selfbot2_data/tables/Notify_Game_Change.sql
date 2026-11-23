CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Notify_Game_Change` (
	`ID` BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Streamer_ID` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Changed` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Game` VARCHAR(200) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Streamer_Changed` (`Streamer_ID`, `Changed`) USING BTREE
)
COMMENT='Kategoriewechsel eines notify-live-Streamers waehrend des Streams ("games played" in der Offline-Ansage)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
