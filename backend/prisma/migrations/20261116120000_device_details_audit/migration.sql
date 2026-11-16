-- AlterTable
ALTER TABLE `Device` ADD COLUMN `assetTag` VARCHAR(30) NULL,
    ADD COLUMN `location` VARCHAR(50) NULL,
    ADD COLUMN `model` VARCHAR(50) NULL,
    ADD COLUMN `purchasedAt` DATE NULL,
    ADD COLUMN `status` ENUM('IN_USE', 'STORAGE', 'RETIRED') NOT NULL DEFAULT 'IN_USE',
    ADD COLUMN `vendor` VARCHAR(50) NULL;

-- AlterTable
ALTER TABLE `Incident` ADD COLUMN `category` VARCHAR(30) NULL,
    ADD COLUMN `severity` ENUM('LOW', 'MEDIUM', 'HIGH') NOT NULL DEFAULT 'MEDIUM';

-- CreateTable
CREATE TABLE `AuditLog` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actor` VARCHAR(50) NULL,
    `action` VARCHAR(30) NOT NULL,
    `entity` VARCHAR(20) NOT NULL,
    `entityId` INTEGER NULL,
    `summary` VARCHAR(300) NOT NULL,

    INDEX `AuditLog_entity_entityId_idx`(`entity`, `entityId`),
    INDEX `AuditLog_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `Device_assetTag_key` ON `Device`(`assetTag`);

