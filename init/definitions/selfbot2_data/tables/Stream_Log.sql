CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_Log` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Started_At` VARCHAR(32) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'ISO, UTC',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`User_ID`, `Started_At`) USING BTREE
)
COMMENT='Einzelne Streams (!howmanystream), getrennt von den Streamtagen in Stream_Streak_Day'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
