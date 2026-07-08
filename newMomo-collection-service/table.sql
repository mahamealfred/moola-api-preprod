-- ============================================================
-- newMomo-collection-service Database Tables
-- ============================================================

-- 1. Main collection transactions table (mirrors money_collection + callbackUrl)
CREATE TABLE IF NOT EXISTS `new_money_collection` (
  `id`                    BIGINT NOT NULL AUTO_INCREMENT,
  `referenceId`           VARCHAR(255) NOT NULL,
  `operationReferenceId`  VARCHAR(255) DEFAULT NULL,
  `provider`              VARCHAR(50) NOT NULL,
  `customerAccountNumber` VARCHAR(50) NOT NULL,
  `customerName`          VARCHAR(255) NOT NULL,
  `currencyCode`          VARCHAR(10) NOT NULL DEFAULT 'RWF',
  `amount`                DECIMAL(10,2) NOT NULL,
  `status`                VARCHAR(50) NOT NULL DEFAULT 'pending',
  `message`               TEXT DEFAULT NULL,
  `agentId`               VARCHAR(100) DEFAULT NULL,
  `transactionId`         VARCHAR(50) DEFAULT NULL,
  `callbackUrl`           VARCHAR(2048) DEFAULT NULL,
  `requestPayload`        LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `responsePayload`       LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `additionalProperties`  LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `createdAt`             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_new_money_collection_referenceId` (`referenceId`),
  KEY `idx_nmc_operationReferenceId` (`operationReferenceId`),
  KEY `idx_nmc_provider` (`provider`),
  KEY `idx_nmc_status` (`status`),
  KEY `idx_nmc_agentId` (`agentId`),
  KEY `idx_nmc_customerAccountNumber` (`customerAccountNumber`),
  KEY `idx_nmc_createdAt` (`createdAt`),
  KEY `idx_nmc_transactionId` (`transactionId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 2. Webhook subscriptions — clients register their callback URLs here
-- ============================================================
CREATE TABLE IF NOT EXISTS `webhook_subscription` (
  `id`          INT NOT NULL AUTO_INCREMENT,
  `clientId`    VARCHAR(100) NOT NULL,
  `clientName`  VARCHAR(255) DEFAULT NULL,
  `callbackUrl` VARCHAR(2048) NOT NULL,
  `secret`      VARCHAR(255) NOT NULL,
  `events`      SET('collection.success','collection.failed','collection.pending') NOT NULL DEFAULT 'collection.success,collection.failed',
  `active`      TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_webhook_subscription_clientId` (`clientId`),
  KEY `idx_ws_active` (`active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. Webhook delivery log — tracks every outbound webhook attempt
-- ============================================================
CREATE TABLE IF NOT EXISTS `webhook_delivery_log` (
  `id`              BIGINT NOT NULL AUTO_INCREMENT,
  `referenceId`     VARCHAR(255) NOT NULL,
  `callbackUrl`     VARCHAR(2048) NOT NULL,
  `event`           VARCHAR(50) NOT NULL DEFAULT 'collection.status_changed',
  `payload`         LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `httpStatus`      INT DEFAULT NULL,
  `responseBody`    TEXT DEFAULT NULL,
  `deliveryStatus`  ENUM('pending','delivered','failed') NOT NULL DEFAULT 'pending',
  `attemptCount`    INT NOT NULL DEFAULT 0,
  `maxAttempts`     INT NOT NULL DEFAULT 5,
  `nextRetryAt`     DATETIME DEFAULT NULL,
  `lastAttemptAt`   DATETIME DEFAULT NULL,
  `createdAt`       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_wdl_referenceId` (`referenceId`),
  KEY `idx_wdl_deliveryStatus` (`deliveryStatus`),
  KEY `idx_wdl_nextRetryAt` (`nextRetryAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
