CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Streak_Extra_Channel` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Added_By` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`User_ID`) USING BTREE
)
COMMENT='Zusaetzlich per Helix gepollte Channels ohne Join/Mod (!streaktrack)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
