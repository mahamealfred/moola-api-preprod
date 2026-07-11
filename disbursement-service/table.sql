-- ============================================================
-- disbursement-service Database Tables
-- ============================================================

-- 1. Agent bank accounts (MoMo + bank destinations for disbursement)
CREATE TABLE IF NOT EXISTS `agent_bank_accounts` (
  `id`                CHAR(36) NOT NULL DEFAULT (UUID()),
  `agentId`           VARCHAR(100) NOT NULL,
  `bankName`          VARCHAR(100) NOT NULL COMMENT 'AzamPay provider code: MTN, AIRTEL, BK, EQUITY, etc.',
  `accountNumber`     VARCHAR(255) NOT NULL COMMENT 'Encrypted at rest; MSISDN for MNOs, account no. for banks',
  `accountHolderName` VARCHAR(255) NOT NULL,
  `branchCode`        VARCHAR(50) DEFAULT NULL,
  `swiftBic`          VARCHAR(20) DEFAULT NULL,
  `country`           VARCHAR(10) NOT NULL DEFAULT 'RW',
  `currency`          VARCHAR(10) NOT NULL DEFAULT 'RWF',
  `isVerified`        TINYINT(1) NOT NULL DEFAULT 0,
  `verificationDate`  DATETIME DEFAULT NULL,
  `verifiedName`      VARCHAR(255) DEFAULT NULL COMMENT 'Name returned by AzamPay NameLookup',
  `isPrimary`         TINYINT(1) NOT NULL DEFAULT 0,
  `isActive`          TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt`         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_aba_agentId`       (`agentId`),
  KEY `idx_aba_isVerified`    (`isVerified`),
  KEY `idx_aba_isPrimary`     (`isPrimary`),
  KEY `idx_aba_isActive`      (`isActive`),
  KEY `idx_aba_bankName`      (`bankName`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 2. Per-agent disbursement settings
-- ============================================================
CREATE TABLE IF NOT EXISTS `disbursement_settings` (
  `id`                       BIGINT NOT NULL AUTO_INCREMENT,
  `agentId`                  VARCHAR(100) NOT NULL,
  `defaultBankAccountId`     CHAR(36) DEFAULT NULL,
  `minimumWithdrawalAmount`  DECIMAL(12,2) NOT NULL DEFAULT 500.00,
  `maximumDailyWithdrawal`   DECIMAL(12,2) NOT NULL DEFAULT 1000000.00,
  `dailyWithdrawnAmount`     DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `dailyResetDate`           DATE DEFAULT NULL,
  `processingFeePercentage`  DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `isAutoDisbursementEnabled` TINYINT(1) NOT NULL DEFAULT 0,
  `createdAt`                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ds_agentId` (`agentId`),
  KEY `idx_ds_defaultBankAccountId` (`defaultBankAccountId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. Disbursement transactions
-- ============================================================
CREATE TABLE IF NOT EXISTS `disbursement_transactions` (
  `id`                  CHAR(36) NOT NULL DEFAULT (UUID()),
  `agentId`             VARCHAR(100) NOT NULL,
  `bankAccountId`       CHAR(36) DEFAULT NULL,
  `bankName`            VARCHAR(100) NOT NULL,
  `accountNumber`       VARCHAR(255) NOT NULL,
  `accountHolderName`   VARCHAR(255) NOT NULL,
  `amount`              DECIMAL(12,2) NOT NULL,
  `currency`            VARCHAR(10) NOT NULL DEFAULT 'RWF',
  `status`              ENUM('PENDING','PROCESSING','COMPLETED','FAILED','REVERSED') NOT NULL DEFAULT 'PENDING',
  `externalReferenceId` VARCHAR(30) NOT NULL COMMENT 'Our ID sent to AzamPay (≤30 chars, unique per merchant)',
  `pgReferenceId`       VARCHAR(100) DEFAULT NULL COMMENT 'AzamPay pgReferenceId from disburse response',
  `fspReferenceId`      VARCHAR(100) DEFAULT NULL COMMENT 'Partner settlement ref (MTN ID, etc.)',
  `processingFee`       DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `platformFee`         DECIMAL(10,2) NOT NULL DEFAULT 100.00 COMMENT 'AzamPay platform fee per transaction',
  `description`         TEXT DEFAULT NULL,
  `failureReason`       TEXT DEFAULT NULL,
  `retryCount`          INT NOT NULL DEFAULT 0,
  `maxRetries`          INT NOT NULL DEFAULT 3,
  `requestPayload`      LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `responsePayload`     LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `callbackPayload`     LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `metadata`            LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `coreDebitTransactionId` VARCHAR(100) DEFAULT NULL COMMENT 'Cyclos confirmMemberPayment response ID',
  `coreDebitStatus`     VARCHAR(50) DEFAULT NULL,
  `callbackUrl`         VARCHAR(2048) DEFAULT NULL COMMENT 'Per-transaction client webhook URL, notified in real time on resolution',
  `transactionDate`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completionDate`      DATETIME DEFAULT NULL,
  `createdAt`           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dt_externalReferenceId` (`externalReferenceId`),
  KEY `idx_dt_agentId`       (`agentId`),
  KEY `idx_dt_status`        (`status`),
  KEY `idx_dt_pgReferenceId` (`pgReferenceId`),
  KEY `idx_dt_bankAccountId` (`bankAccountId`),
  KEY `idx_dt_createdAt`     (`createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4b. Webhook subscriptions — clients register their callback URLs here
-- ============================================================
CREATE TABLE IF NOT EXISTS `webhook_subscription` (
  `id`          INT NOT NULL AUTO_INCREMENT,
  `clientId`    VARCHAR(100) NOT NULL,
  `clientName`  VARCHAR(255) DEFAULT NULL,
  `callbackUrl` VARCHAR(2048) NOT NULL,
  `secret`      VARCHAR(255) NOT NULL,
  `events`      SET('disbursement.completed','disbursement.failed') NOT NULL DEFAULT 'disbursement.completed,disbursement.failed',
  `active`      TINYINT(1) NOT NULL DEFAULT 1,
  `createdAt`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_webhook_subscription_clientId` (`clientId`),
  KEY `idx_ws_active` (`active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4c. Webhook delivery log — tracks every outbound webhook attempt
-- ============================================================
CREATE TABLE IF NOT EXISTS `webhook_delivery_log` (
  `id`              BIGINT NOT NULL AUTO_INCREMENT,
  `referenceId`     VARCHAR(255) NOT NULL,
  `callbackUrl`     VARCHAR(2048) NOT NULL,
  `event`           VARCHAR(50) NOT NULL DEFAULT 'disbursement.status_changed',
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

-- ============================================================
-- 4. Inbound AzamPay settlement callbacks store
-- ============================================================
CREATE TABLE IF NOT EXISTS `disbursement_callbacks` (
  `id`                BIGINT NOT NULL AUTO_INCREMENT,
  `transactionid`     VARCHAR(100) NOT NULL COMMENT 'AzamPay pgReferenceId echoed as transactionid',
  `utilityref`        VARCHAR(30) DEFAULT NULL COMMENT 'Our externalReferenceId',
  `transactionstatus` VARCHAR(50) DEFAULT NULL,
  `amount`            VARCHAR(50) DEFAULT NULL,
  `msisdn`            VARCHAR(50) DEFAULT NULL,
  `operator`          VARCHAR(50) DEFAULT NULL,
  `reference`         VARCHAR(100) DEFAULT NULL COMMENT 'FSP settlement reference',
  `message`           TEXT DEFAULT NULL,
  `rawPayload`        LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `receivedAt`        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `createdAt`         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dc_transactionid`     (`transactionid`),
  KEY `idx_dc_utilityref`        (`utilityref`),
  KEY `idx_dc_transactionstatus` (`transactionstatus`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 6. Disbursement audit log
-- ============================================================
CREATE TABLE IF NOT EXISTS `disbursement_audit_logs` (
  `id`             BIGINT NOT NULL AUTO_INCREMENT,
  `transactionId`  CHAR(36) DEFAULT NULL,
  `referenceId`    VARCHAR(100) DEFAULT NULL,
  `actionType`     VARCHAR(50) NOT NULL,
  `oldStatus`      VARCHAR(50) DEFAULT NULL,
  `newStatus`      VARCHAR(50) DEFAULT NULL,
  `performedBy`    VARCHAR(100) DEFAULT NULL,
  `stage`          VARCHAR(50) DEFAULT NULL,
  `message`        TEXT DEFAULT NULL,
  `metadata`       LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  `ipAddress`      VARCHAR(45) DEFAULT NULL,
  `userAgent`      VARCHAR(500) DEFAULT NULL,
  `createdAt`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_dal_transactionId` (`transactionId`),
  KEY `idx_dal_referenceId`   (`referenceId`),
  KEY `idx_dal_actionType`    (`actionType`),
  KEY `idx_dal_stage`         (`stage`),
  KEY `idx_dal_createdAt`     (`createdAt`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- Migration note: if `disbursement_transactions` already exists in your
-- database (deployed before the callbackUrl/webhook feature), run this once:
--   ALTER TABLE disbursement_transactions ADD COLUMN callbackUrl VARCHAR(2048) DEFAULT NULL;
-- ============================================================
