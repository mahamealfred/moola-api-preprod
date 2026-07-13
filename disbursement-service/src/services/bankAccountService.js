import sequelize from '../db/config.js';
import logger from '../utils/logger.js';
import { nameLookup } from './azampayDisbursementService.js';

export const registerBankAccount = async ({
  agentId, bankName, accountNumber, accountHolderName,
  branchCode = null, swiftBic = null, country = 'RW', currency = 'RWF',
}) => {
  if (!agentId || !bankName || !accountNumber || !accountHolderName) {
    throw new Error('agentId, bankName, accountNumber, accountHolderName are required');
  }

  // Check for duplicate (same agent + same account number + same bank)
  const [existing] = await sequelize.query(
    `SELECT id FROM agent_bank_accounts
     WHERE agentId = ? AND bankName = ? AND accountNumber = ? AND isActive = 1 LIMIT 1`,
    { replacements: [agentId, bankName, accountNumber], type: sequelize.QueryTypes.SELECT }
  );
  if (existing) {
    throw new Error('This bank account is already registered for your profile');
  }

  // First account for this agent → set as primary
  const [countRow] = await sequelize.query(
    'SELECT COUNT(*) AS cnt FROM agent_bank_accounts WHERE agentId = ? AND isActive = 1',
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );
  const isPrimary = (countRow?.cnt ?? 0) === 0 ? 1 : 0;

  const [result] = await sequelize.query(
    `INSERT INTO agent_bank_accounts
       (agentId, bankName, accountNumber, accountHolderName,
        branchCode, swiftBic, country, currency, isPrimary, isActive, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
    {
      replacements: [
        agentId, bankName, accountNumber, accountHolderName,
        branchCode, swiftBic, country, currency, isPrimary,
      ],
      type: sequelize.QueryTypes.INSERT,
    }
  );

  return getAccountById(result, agentId);
};

export const getBankAccounts = async (agentId) => {
  const accounts = await sequelize.query(
    `SELECT id, agentId, bankName, accountNumber, accountHolderName,
            branchCode, swiftBic, country, currency,
            isVerified, verificationDate, verifiedName, isPrimary, isActive, createdAt, updatedAt
     FROM agent_bank_accounts
     WHERE agentId = ? AND isActive = 1
     ORDER BY isPrimary DESC, createdAt DESC`,
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );
  return accounts;
};

export const getAccountById = async (id, agentId) => {
  const [account] = await sequelize.query(
    `SELECT id, agentId, bankName, accountNumber, accountHolderName,
            branchCode, swiftBic, country, currency,
            isVerified, verificationDate, verifiedName, isPrimary, isActive, createdAt, updatedAt
     FROM agent_bank_accounts
     WHERE id = ? AND agentId = ? AND isActive = 1 LIMIT 1`,
    { replacements: [id, agentId], type: sequelize.QueryTypes.SELECT }
  );
  return account || null;
};

export const setPrimaryAccount = async (id, agentId) => {
  await sequelize.query(
    'UPDATE agent_bank_accounts SET isPrimary = 0, updatedAt = NOW() WHERE agentId = ?',
    { replacements: [agentId], type: sequelize.QueryTypes.UPDATE }
  );
  await sequelize.query(
    'UPDATE agent_bank_accounts SET isPrimary = 1, updatedAt = NOW() WHERE id = ? AND agentId = ?',
    { replacements: [id, agentId], type: sequelize.QueryTypes.UPDATE }
  );
};

export const updateBankAccount = async (id, agentId, updates) => {
  const allowed = ['accountHolderName', 'branchCode', 'swiftBic'];
  const sets = [];
  const vals = [];
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`\`${key}\` = ?`);
      vals.push(updates[key]);
    }
  }
  if (!sets.length) throw new Error('No updatable fields provided');
  sets.push('isVerified = 0', 'verificationDate = NULL', 'verifiedName = NULL', 'updatedAt = NOW()');
  vals.push(id, agentId);

  await sequelize.query(
    `UPDATE agent_bank_accounts SET ${sets.join(', ')} WHERE id = ? AND agentId = ? AND isActive = 1`,
    { replacements: vals, type: sequelize.QueryTypes.UPDATE }
  );
  return getAccountById(id, agentId);
};

export const deactivateBankAccount = async (id, agentId) => {
  const account = await getAccountById(id, agentId);
  if (!account) throw new Error('Bank account not found');
  if (account.isPrimary) {
    throw new Error('Cannot remove the primary bank account. Set another as primary first.');
  }
  await sequelize.query(
    'UPDATE agent_bank_accounts SET isActive = 0, updatedAt = NOW() WHERE id = ? AND agentId = ?',
    { replacements: [id, agentId], type: sequelize.QueryTypes.UPDATE }
  );
};

/**
 * Verify account via provider NameLookup — updates isVerified + verifiedName.
 */
export const verifyBankAccount = async (id, agentId) => {
  const account = await getAccountById(id, agentId);
  if (!account) throw new Error('Bank account not found');

  logger.info('Verifying bank account via NameLookup', { id, agentId, bankName: account.bankName, accountNumber: account.accountNumber });

  const lookup = await nameLookup(account.accountNumber);

  await sequelize.query(
    `UPDATE agent_bank_accounts
     SET isVerified = 1, verificationDate = NOW(), verifiedName = ?, updatedAt = NOW()
     WHERE id = ? AND agentId = ?`,
    { replacements: [lookup.accountName, id, agentId], type: sequelize.QueryTypes.UPDATE }
  );

  return { ...account, isVerified: 1, verifiedName: lookup.accountName, provider: lookup.provider };
};

export const getPrimaryAccount = async (agentId) => {
  const [account] = await sequelize.query(
    `SELECT * FROM agent_bank_accounts
     WHERE agentId = ? AND isPrimary = 1 AND isActive = 1 LIMIT 1`,
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );
  return account || null;
};

// ── Settings ──────────────────────────────────────────────────────────────

export const getSettings = async (agentId) => {
  const [row] = await sequelize.query(
    'SELECT * FROM disbursement_settings WHERE agentId = ? LIMIT 1',
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );

  if (row) return row;

  // Auto-create defaults
  await sequelize.query(
    `INSERT INTO disbursement_settings (agentId, createdAt, updatedAt) VALUES (?, NOW(), NOW())
     ON DUPLICATE KEY UPDATE updatedAt = NOW()`,
    { replacements: [agentId], type: sequelize.QueryTypes.INSERT }
  );
  const [created] = await sequelize.query(
    'SELECT * FROM disbursement_settings WHERE agentId = ? LIMIT 1',
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );
  return created;
};

export const updateSettings = async (agentId, updates) => {
  const allowed = ['defaultBankAccountId', 'minimumWithdrawalAmount', 'maximumDailyWithdrawal', 'processingFeePercentage', 'isAutoDisbursementEnabled'];
  const sets = [];
  const vals = [];
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      sets.push(`\`${key}\` = ?`);
      vals.push(updates[key]);
    }
  }
  if (!sets.length) return getSettings(agentId);
  sets.push('updatedAt = NOW()');
  vals.push(agentId);

  await sequelize.query(
    `UPDATE disbursement_settings SET ${sets.join(', ')} WHERE agentId = ?`,
    { replacements: vals, type: sequelize.QueryTypes.UPDATE }
  );
  return getSettings(agentId);
};

export const resetDailyLimit = async (agentId) => {
  await sequelize.query(
    `UPDATE disbursement_settings
     SET dailyWithdrawnAmount = 0, dailyResetDate = CURDATE(), updatedAt = NOW()
     WHERE agentId = ?`,
    { replacements: [agentId], type: sequelize.QueryTypes.UPDATE }
  );
};

export const addToDailyWithdrawn = async (agentId, amount) => {
  await sequelize.query(
    `UPDATE disbursement_settings
     SET dailyWithdrawnAmount = dailyWithdrawnAmount + ?, updatedAt = NOW()
     WHERE agentId = ?`,
    { replacements: [amount, agentId], type: sequelize.QueryTypes.UPDATE }
  );
};
