CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Channel_Chat_Module` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Chat_Module` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Specific_Arguments` LONGTEXT NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	PRIMARY KEY (`Channel`, `Chat_Module`) USING BTREE,
	CONSTRAINT `FK_Channel_Chat_Module_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
