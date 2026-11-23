CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_State` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Started` DATETIME(3) NOT NULL,
	`Game` VARCHAR(200) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`Channel`) USING BTREE,
	CONSTRAINT `FK_Stream_State_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Laufender Stream: Startzeit und Spiel (ueberlebt Neustarts)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
