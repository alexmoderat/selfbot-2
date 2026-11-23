CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Justlog_Extra` (
	`Channel_Name` VARCHAR(100) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Added` DATETIME(3) NOT NULL DEFAULT current_timestamp(3),
	PRIMARY KEY (`Channel_Name`) USING BTREE
)
COMMENT='Channels, die justlog mitschreibt, obwohl der Bot nicht drin ist (!logchannel add)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
