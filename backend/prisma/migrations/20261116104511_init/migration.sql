-- CreateTable
CREATE TABLE `Department` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(50) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `Department_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Subnet` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(50) NOT NULL,
    `network` VARCHAR(15) NOT NULL,
    `prefix` TINYINT UNSIGNED NOT NULL,
    `networkInt` INTEGER UNSIGNED NOT NULL,
    `broadcastInt` INTEGER UNSIGNED NOT NULL,
    `note` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `departmentId` INTEGER NOT NULL,

    INDEX `Subnet_networkInt_broadcastInt_idx`(`networkInt`, `broadcastInt`),
    UNIQUE INDEX `Subnet_network_prefix_key`(`network`, `prefix`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Device` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(50) NOT NULL,
    `type` ENUM('PC', 'SERVER', 'PRINTER', 'NETWORK', 'OTHER') NOT NULL DEFAULT 'PC',
    `mac` VARCHAR(17) NULL,
    `owner` VARCHAR(50) NULL,
    `note` VARCHAR(200) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `departmentId` INTEGER NULL,

    UNIQUE INDEX `Device_name_key`(`name`),
    UNIQUE INDEX `Device_mac_key`(`mac`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IpAllocation` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ip` VARCHAR(15) NOT NULL,
    `ipInt` INTEGER UNSIGNED NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `subnetId` INTEGER NOT NULL,
    `deviceId` INTEGER NOT NULL,

    UNIQUE INDEX `IpAllocation_ip_key`(`ip`),
    INDEX `IpAllocation_subnetId_ipInt_idx`(`subnetId`, `ipInt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ScanRun` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `status` ENUM('RUNNING', 'DONE', 'FAILED') NOT NULL DEFAULT 'RUNNING',
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,
    `hostsScanned` INTEGER NOT NULL DEFAULT 0,
    `error` VARCHAR(300) NULL,
    `okCount` INTEGER NOT NULL DEFAULT 0,
    `noResponseCount` INTEGER NOT NULL DEFAULT 0,
    `unregisteredCount` INTEGER NOT NULL DEFAULT 0,
    `macMismatchCount` INTEGER NOT NULL DEFAULT 0,
    `subnetId` INTEGER NOT NULL,

    INDEX `ScanRun_subnetId_startedAt_idx`(`subnetId`, `startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ScanResult` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ip` VARCHAR(15) NOT NULL,
    `ipInt` INTEGER UNSIGNED NOT NULL,
    `verdict` ENUM('OK', 'NO_RESPONSE', 'UNREGISTERED', 'MAC_MISMATCH') NOT NULL,
    `pingOk` BOOLEAN NOT NULL,
    `arpOk` BOOLEAN NOT NULL,
    `observedMac` VARCHAR(17) NULL,
    `ledgerMac` VARCHAR(17) NULL,
    `deviceId` INTEGER NULL,
    `deviceName` VARCHAR(50) NULL,
    `note` VARCHAR(200) NOT NULL,
    `scanRunId` INTEGER NOT NULL,

    INDEX `ScanResult_scanRunId_ipInt_idx`(`scanRunId`, `ipInt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Incident` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `ip` VARCHAR(15) NULL,
    `status` ENUM('OPEN', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
    `occurredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `deviceId` INTEGER NULL,

    INDEX `Incident_status_occurredAt_idx`(`status`, `occurredAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `IncidentAction` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `note` TEXT NOT NULL,
    `actor` VARCHAR(50) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `incidentId` INTEGER NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `Subnet` ADD CONSTRAINT `Subnet_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `Department`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Device` ADD CONSTRAINT `Device_departmentId_fkey` FOREIGN KEY (`departmentId`) REFERENCES `Department`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IpAllocation` ADD CONSTRAINT `IpAllocation_subnetId_fkey` FOREIGN KEY (`subnetId`) REFERENCES `Subnet`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IpAllocation` ADD CONSTRAINT `IpAllocation_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `Device`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ScanRun` ADD CONSTRAINT `ScanRun_subnetId_fkey` FOREIGN KEY (`subnetId`) REFERENCES `Subnet`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ScanResult` ADD CONSTRAINT `ScanResult_scanRunId_fkey` FOREIGN KEY (`scanRunId`) REFERENCES `ScanRun`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Incident` ADD CONSTRAINT `Incident_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `Device`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `IncidentAction` ADD CONSTRAINT `IncidentAction_incidentId_fkey` FOREIGN KEY (`incidentId`) REFERENCES `Incident`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
