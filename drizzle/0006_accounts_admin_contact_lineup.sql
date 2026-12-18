-- Apply once to an existing schema before deploying the new application.

ALTER TABLE `derbynames` ADD COLUMN `directoryId` varchar(36) NULL;

UPDATE `derbynames` SET `directoryId` = UUID() WHERE `directoryId` IS NULL;

ALTER TABLE `derbynames` MODIFY COLUMN `directoryId` varchar(36) NOT NULL DEFAULT (UUID()),
  ADD CONSTRAINT `derbynames_directoryId_unique` UNIQUE (`directoryId`);

CREATE TABLE `accounts` (
	`userId` int NOT NULL,
	`preferredPosition` varchar(24),
	`sharePosition` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `accounts_userId` PRIMARY KEY(`userId`)
);

CREATE TABLE `admin_audit` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actorId` int NOT NULL,
	`operation` varchar(100) NOT NULL,
	`affectedCount` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `admin_audit_id` PRIMARY KEY(`id`)
);

CREATE TABLE `contact_replies` (
	`id` varchar(36) NOT NULL,
	`contactId` varchar(36) NOT NULL,
	`actorId` int NOT NULL,
	`message` text NOT NULL,
	`status` varchar(24) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `contact_replies_id` PRIMARY KEY(`id`)
);

CREATE TABLE `contacts` (
	`id` varchar(36) NOT NULL,
	`email` varchar(255) NOT NULL,
	`category` varchar(24) NOT NULL,
	`subject` varchar(200) NOT NULL,
	`message` text NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'new',
	`verifiedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `contacts_id` PRIMARY KEY(`id`)
);

CREATE TABLE `email_links` (
	`digest` varchar(64) NOT NULL,
	`email` varchar(255) NOT NULL,
	`purpose` varchar(24) NOT NULL,
	`subject` varchar(64),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`expiresAt` timestamp NOT NULL,
	CONSTRAINT `email_links_digest` PRIMARY KEY(`digest`)
);

CREATE TABLE `lineups` (
	`userId` int NOT NULL,
	`revision` int NOT NULL,
	`mutationId` varchar(36) NOT NULL,
	`state` json NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `lineups_userId` PRIMARY KEY(`userId`)
);

CREATE TABLE `privacy_erasures` (
	`subjectDigest` varchar(64) NOT NULL,
	`erasedAt` timestamp(3) NOT NULL,
	CONSTRAINT `privacy_erasures_subjectDigest` PRIMARY KEY(`subjectDigest`)
);

CREATE TABLE `privacy_exports` (
	`digest` varchar(64) NOT NULL,
	`contactId` varchar(36) NOT NULL,
	`archive` mediumtext NOT NULL,
	`expiresAt` timestamp NOT NULL,
	CONSTRAINT `privacy_exports_digest` PRIMARY KEY(`digest`)
);

CREATE TABLE `sessions` (
	`digest` varchar(64) NOT NULL,
	`userId` int NOT NULL,
	`expiresAt` timestamp NOT NULL,
	CONSTRAINT `sessions_digest` PRIMARY KEY(`digest`)
);

CREATE INDEX `replies_contact_idx` ON `contact_replies` (`contactId`);

CREATE INDEX `contact_email_idx` ON `contacts` (`email`,`createdAt`);

CREATE INDEX `email_links_rate_idx` ON `email_links` (`email`,`purpose`,`createdAt`);

CREATE INDEX `export_contact_idx` ON `privacy_exports` (`contactId`);

CREATE INDEX `sessions_user_idx` ON `sessions` (`userId`);
