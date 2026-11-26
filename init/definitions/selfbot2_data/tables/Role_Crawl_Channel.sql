CREATE TABLE IF NOT EXISTS `selfbot2_data`.`Role_Crawl_Channel` (
	`Login` VARCHAR(64) NOT NULL COLLATE 'utf8mb4_general_ci',
	`Twitch_ID` VARCHAR(32) NULL COLLATE 'utf8mb4_general_ci',
	`Last_Crawled` DATETIME(3) NULL,
	`Missing` TINYINT(1) NOT NULL DEFAULT 0,
	PRIMARY KEY (`Login`) USING BTREE,
	INDEX `Last_Crawled` (`Last_Crawled`) USING BTREE
)
COMMENT='Warteschlange des Rollen-Crawlers; Missing = Twitch kennt den Login nicht (gesperrt, geloescht, umbenannt)'
CHARSET=utf8mb4
COLLATE='utf8mb4_general_ci'
ENGINE=InnoDB;
