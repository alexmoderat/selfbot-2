CREATE TABLE IF NOT EXISTS `selfbot2_core`.`Channel` (
	`ID` INT(10) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Platform` INT(10) UNSIGNED NOT NULL,
	`Specific_ID` VARCHAR(64) NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Twitch-Broadcaster-ID',
	`Mode` ENUM('Inactive','Read','Write','VIP','Moderator') NOT NULL DEFAULT 'Write' COLLATE 'utf8mb4_general_ci',
	`Description` TEXT NULL DEFAULT NULL COLLATE 'utf8mb4_general_ci',
	`Links_Allowed` TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Wie Supibot: 0 = Links in Antworten werden ersetzt',
	`Logging` SET('Lines','Meta') NULL DEFAULT 'Lines,Meta' COLLATE 'utf8mb4_general_ci' COMMENT 'Wie Supibot: Lines = selfbot2_chat_line.<channel>, Meta = Message_Meta_User_Alias',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	UNIQUE INDEX `Platform_Specific_ID` (`Platform`, `Specific_ID`) USING BTREE,
	INDEX `Name` (`Name`) USING BTREE
)
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
