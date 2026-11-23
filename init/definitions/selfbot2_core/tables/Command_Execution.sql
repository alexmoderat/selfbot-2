CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Command_Execution` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`User_Alias` INT(10) UNSIGNED NOT NULL,
	`Command` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Platform` INT(10) UNSIGNED NOT NULL,
	`Channel` INT(10) UNSIGNED NULL DEFAULT NULL,
	`Executed` DATETIME(3) NOT NULL,
	`Success` TINYINT(1) UNSIGNED NOT NULL,
	`Invocation` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Arguments` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Result` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Execution_Time` DECIMAL(10,3) NULL DEFAULT NULL COMMENT 'Millisekunden',
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `User_Alias` (`User_Alias`) USING BTREE,
	INDEX `Command` (`Command`) USING BTREE,
	INDEX `Executed` (`Executed`) USING BTREE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
