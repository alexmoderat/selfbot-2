CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Stream_Hash_Log` (
	`ID` BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Channel, dem gefolgt wurde',
	`User_ID` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci' COMMENT 'Live-Follower',
	`Hash` BIGINT(20) UNSIGNED NOT NULL COMMENT 'dHash des Thumbnails, als Zahl fuer BIT_COUNT(a ^ b)',
	`Seen_At` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`ID`) USING BTREE,
	INDEX `Seen_At` (`Seen_At`) USING BTREE
)
COMMENT='Thumbnail-Hashes von Live-Followern (Fake-Live-Erkennung, 7 Tage)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
