CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Spam_Domain` (
	`Domain` VARCHAR(255) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Learned_By` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Source_Channel` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Source_User` VARCHAR(100) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Source_Message` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Created` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	`Hits` INT(10) UNSIGNED NOT NULL DEFAULT 0,
	`Last_Hit` DATETIME(3) NULL DEFAULT NULL,
	PRIMARY KEY (`Domain`) USING BTREE
)
COMMENT='Gelernte Spam-Domains aus versteckten Links (alexmoderat, 10.11.2026)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
