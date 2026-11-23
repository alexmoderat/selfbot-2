CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Notify_Stream_State` (
	`Streamer_ID` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Started` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Game` VARCHAR(200) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`Streamer_ID`) USING BTREE
)
COMMENT='Laufender Stream eines notify-live-Streamers (Start, Spiel) fuer die Offline-Ansage - uebersteht Neustarts'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
