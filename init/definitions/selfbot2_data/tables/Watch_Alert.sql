CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Watch_Alert` (
	`Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(64) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Reason` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Added_By` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Login`) USING BTREE,
	INDEX `User_ID` (`User_ID`) USING BTREE
)
COMMENT='Globale Beobachtungsliste (!watchalert): jede Nachricht wird im Mod-Log gemeldet'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
