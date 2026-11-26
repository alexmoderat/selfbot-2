CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Role_Entry` (
	`Channel_Login` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Role` ENUM('mod', 'vip') NOT NULL,
	`User_Login` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(32) NULL COLLATE 'utf8mb4_general_ci',
	`Granted_At` DATETIME(3) NULL,
	`First_Seen` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Last_Seen` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Removed_At` DATETIME(3) NULL COMMENT 'Beim Crawl nicht mehr in der vollstaendigen Liste (Zeitpunkt der Feststellung)',
	PRIMARY KEY (`Channel_Login`, `Role`, `User_Login`) USING BTREE,
	INDEX `User_Role` (`User_Login`, `Role`) USING BTREE
)
COMMENT='Mods und VIPs je Channel, selbst von Twitch gelesen (crons/role-crawl)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
