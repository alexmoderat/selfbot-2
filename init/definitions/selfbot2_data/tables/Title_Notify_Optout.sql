CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Title_Notify_Optout` (
	`Streamer_ID` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Streamer_ID`) USING BTREE
)
COMMENT='titlenotify optout: auf diese Streamer kann niemand einen Titel-Alarm setzen'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
