CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Channel_Data` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Property` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Value` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin' COMMENT 'JSON-kodierter Wert',
	PRIMARY KEY (`Channel`, `Property`) USING BTREE,
	CONSTRAINT `FK_Channel_Data_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
