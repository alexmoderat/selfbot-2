CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Moderation_Preset_Channel` (
	`Preset` INT(10) UNSIGNED NOT NULL,
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Enabled_By` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Enabled` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Preset`, `Channel`) USING BTREE,
	INDEX `Channel` (`Channel`) USING BTREE,
	CONSTRAINT `FK_Moderation_Preset_Channel_Preset` FOREIGN KEY (`Preset`) REFERENCES `selfbot2_data`.`Moderation_Preset` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE,
	CONSTRAINT `FK_Moderation_Preset_Channel_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
