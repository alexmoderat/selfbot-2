CREATE TABLE IF NOT EXISTS `selfbot2_data`.`User_Token` (
	`Login` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`User_ID` VARCHAR(20) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Access_Token` VARCHAR(200) NOT NULL COLLATE 'utf8mb4_bin',
	`Refresh_Token` VARCHAR(200) NULL DEFAULT NULL COLLATE 'utf8mb4_bin',
	`Expires` BIGINT(20) UNSIGNED NULL DEFAULT NULL COMMENT 'ms seit Epoch',
	`Updated` DATETIME(3) NOT NULL DEFAULT current_timestamp(3) ON UPDATE current_timestamp(3),
	PRIMARY KEY (`Login`) USING BTREE
)
COMMENT='OAuth-Tokens der Nutzer aus /auth/<user> (sb-v2s Auth-App, sb-v2: user_tokens)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
