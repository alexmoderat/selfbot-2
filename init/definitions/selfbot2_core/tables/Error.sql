CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Error` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Type` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Origin` ENUM('Internal','External') NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Message` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Stack` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Context` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	`Arguments` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	`Timestamp` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
