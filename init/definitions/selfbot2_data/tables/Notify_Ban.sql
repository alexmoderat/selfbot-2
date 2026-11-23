CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Notify_Ban` (
	`Channel` INT(10) UNSIGNED NOT NULL,
	`Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Message` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Notified` DATETIME(3) NULL DEFAULT NULL,
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Channel`, `Login`) USING BTREE,
	CONSTRAINT `FK_Notify_Ban_Channel` FOREIGN KEY (`Channel`) REFERENCES `selfbot2_core`.`Channel` (`ID`) ON UPDATE CASCADE ON DELETE CASCADE
)
COMMENT='notify ban: Ansage, wenn ein Account einen Twitch-Ban bekommt; Notified = schon gemeldet (sb-v2 ban_watch)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
