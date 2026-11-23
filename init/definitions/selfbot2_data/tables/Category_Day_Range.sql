CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Category_Day_Range` (
	`User_ID` varchar(64) NOT NULL,
	`Category` varchar(255) NOT NULL,
	`First_Day` date DEFAULT NULL COMMENT 'NULL = Kategorie gab es schon vor der Tageserfassung',
	`Last_Day` date DEFAULT NULL,
	PRIMARY KEY (`User_ID`,`Category`) USING BTREE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Erster/letzter exakter Tag je Channel und Kategorie (!getdata)';
