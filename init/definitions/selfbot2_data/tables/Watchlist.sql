CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Watchlist` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Reason` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Added_By` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Channel`, `Login`) USING BTREE,
	CONSTRAINT `FK_Watchlist_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Pro-Channel-Merkzettel verdaechtiger Chatter (!watchlist), rein informativ'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
