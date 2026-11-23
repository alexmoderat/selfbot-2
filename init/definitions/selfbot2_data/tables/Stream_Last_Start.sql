CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_Last_Start` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Started_At` VARCHAR(32) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'ISO, UTC',
	`Last_Seen` VARCHAR(32) NULL DEFAULT NULL COLLATE 'ascii_general_ci' COMMENT 'zuletzt live gesehen (= Ende auf ein Cron-Intervall genau)',
	PRIMARY KEY (`User_ID`) USING BTREE
)
COMMENT='Start und Ende des zuletzt gesehenen Streams (!lastlive)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
