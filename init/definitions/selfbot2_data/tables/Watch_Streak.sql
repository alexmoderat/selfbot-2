CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Watch_Streak` (
	`Channel_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Value` INT(10) UNSIGNED NOT NULL,
	`Seen_At` DATETIME(3) NOT NULL,
	`Best_Value` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Best_Seen_At` DATETIME(3) NULL DEFAULT NULL,
	`First_Value` INT(10) UNSIGNED NULL DEFAULT NULL,
	`First_Seen_At` DATETIME(3) NULL DEFAULT NULL,
	PRIMARY KEY (`Channel_ID`, `User_ID`) USING BTREE,
	INDEX `User_Best` (`User_ID`, `Best_Value`) USING BTREE,
	INDEX `Channel_Best` (`Channel_ID`, `Best_Value`) USING BTREE,
	INDEX `Best` (`Best_Value`) USING BTREE
)
COMMENT='Letzter und hoechster geteilter Watch-Streak je Zuschauer und Channel (viewermilestone)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
