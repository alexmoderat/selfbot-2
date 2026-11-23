CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Category_Hours_Month` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Period` CHAR(7) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'YYYY-MM (UTC)',
	`Category` VARCHAR(255) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Seconds` INT(10) UNSIGNED NOT NULL DEFAULT 0,
	PRIMARY KEY (`User_ID`, `Period`, `Category`) USING BTREE
)
COMMENT='Live-Sekunden je Channel, Monat und Kategorie (!hoursstreamedcategories)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
