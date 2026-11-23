CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Autoban_Log` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Property` VARCHAR(50) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Disabled` TINYINT(1) NOT NULL,
	`Changed_By` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Source` VARCHAR(20) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Changed` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Channel_Property` (`Channel`, `Property`) USING BTREE
)
COMMENT='Wer welchen Autoban-Schalter wann umgelegt hat'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
