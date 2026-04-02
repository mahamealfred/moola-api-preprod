import sequelize from './src/db/config.js';

const setupDatabase = async () => {
  try {
    // Create the collection table
    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS \`collection\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`initiatorReferenceId\` VARCHAR(255) NOT NULL COMMENT 'Unique initiator reference ID',
        \`fspReferenceId\` VARCHAR(255) DEFAULT NULL COMMENT 'FSP (Financial Service Provider) reference ID',
        \`pgReferenceId\` VARCHAR(255) DEFAULT NULL COMMENT 'Payment Gateway reference ID',
        \`amount\` VARCHAR(50) NOT NULL COMMENT 'Transaction amount',
        \`status\` VARCHAR(50) NOT NULL COMMENT 'Transaction status (e.g., success, failed, pending)',
        \`message\` TEXT DEFAULT NULL COMMENT 'Status message or description',
        \`operator\` VARCHAR(100) DEFAULT NULL COMMENT 'Operator name (e.g., Airtel, MTN, etc.)',
        \`additionalProperties\` LONGTEXT DEFAULT NULL COMMENT 'JSON object storing dynamic additional properties',
        \`receivedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Timestamp when callback was received',
        \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_collection_initiatorReferenceId\` (\`initiatorReferenceId\`),
        KEY \`idx_collection_fspReferenceId\` (\`fspReferenceId\`),
        KEY \`idx_collection_pgReferenceId\` (\`pgReferenceId\`),
        KEY \`idx_collection_status\` (\`status\`),
        KEY \`idx_collection_operator\` (\`operator\`),
        KEY \`idx_collection_receivedAt\` (\`receivedAt\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stores callback data from payment providers'
    `);

    console.log('✅ Collection table created successfully');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error creating table:', error.message);
    process.exit(1);
  }
};

setupDatabase();
