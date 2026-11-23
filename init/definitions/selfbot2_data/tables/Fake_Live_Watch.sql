CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Fake_Live_Watch` (
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Expires` DATETIME(3) NOT NULL,
	PRIMARY KEY (`Channel_Name`, `User_ID`) USING BTREE
)
COMMENT='Warteliste des fake-live-watch-Crons (bis zu 1 h wiederholt abtasten)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
