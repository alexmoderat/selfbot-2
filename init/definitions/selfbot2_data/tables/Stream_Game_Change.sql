CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_Game_Change` (
	`ID` BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Changed` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Game` VARCHAR(200) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Channel_Changed` (`Channel`, `Changed`) USING BTREE,
	CONSTRAINT `FK_Stream_Game_Change_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='Kategoriewechsel waehrend eines laufenden Streams (broadcast-settings-update)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
