CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Category_Hours_First_Seen` (
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`First_Seen` CHAR(10) NOT NULL COLLATE 'ascii_general_ci' COMMENT 'YYYY-MM-DD',
	PRIMARY KEY (`User_ID`) USING BTREE
)
COMMENT='Tagesgenauer Start des Kategorie-Trackings (eigene Tabelle: kann per Backfill vor dem Cron-Start liegen)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
