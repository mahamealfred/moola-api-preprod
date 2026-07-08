import logger from '../utils/logger.js';
import {
  registerBankAccount,
  getBankAccounts,
  getAccountById,
  verifyBankAccount,
  updateBankAccount,
  deactivateBankAccount,
  setPrimaryAccount,
  getSettings,
  updateSettings,
} from '../services/bankAccountService.js';

export const registerBankAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const { bankName, accountNumber, accountHolderName, branchCode, swiftBic, country, currency } = req.body;

    if (!bankName || !accountNumber || !accountHolderName) {
      return res.status(400).json({ success: false, message: 'bankName, accountNumber, and accountHolderName are required' });
    }
    if (!/^[a-zA-Z0-9\-_.+]+$/.test(accountNumber)) {
      return res.status(400).json({ success: false, message: 'accountNumber contains invalid characters' });
    }

    const account = await registerBankAccount({ agentId, bankName, accountNumber, accountHolderName, branchCode, swiftBic, country, currency });
    return res.status(201).json({ success: true, message: 'Bank account registered successfully', data: account });
  } catch (error) {
    logger.error('Error in registerBankAccountHandler', { error: error.message });
    const isConflict = error.message.includes('already registered');
    return res.status(isConflict ? 409 : 500).json({ success: false, message: error.message });
  }
};

export const getBankAccountsHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const accounts = await getBankAccounts(agentId);
    return res.status(200).json({ success: true, count: accounts.length, data: accounts });
  } catch (error) {
    logger.error('Error in getBankAccountsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getBankAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const account = await getAccountById(req.params.id, agentId);
    if (!account) return res.status(404).json({ success: false, message: 'Bank account not found' });
    return res.status(200).json({ success: true, data: account });
  } catch (error) {
    logger.error('Error in getBankAccountHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const verifyBankAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const result = await verifyBankAccount(req.params.id, agentId);
    return res.status(200).json({ success: true, message: 'Bank account verified successfully', data: result });
  } catch (error) {
    logger.error('Error in verifyBankAccountHandler', { error: error.message });
    return res.status(422).json({ success: false, message: error.message });
  }
};

export const updateBankAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const updated = await updateBankAccount(req.params.id, agentId, req.body);
    if (!updated) return res.status(404).json({ success: false, message: 'Bank account not found' });
    return res.status(200).json({ success: true, message: 'Bank account updated (verification reset)', data: updated });
  } catch (error) {
    logger.error('Error in updateBankAccountHandler', { error: error.message });
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteBankAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    await deactivateBankAccount(req.params.id, agentId);
    return res.status(200).json({ success: true, message: 'Bank account removed' });
  } catch (error) {
    logger.error('Error in deleteBankAccountHandler', { error: error.message });
    const isConflict = error.message.includes('primary');
    return res.status(isConflict ? 409 : 500).json({ success: false, message: error.message });
  }
};

export const setPrimaryAccountHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    await setPrimaryAccount(req.params.id, agentId);
    return res.status(200).json({ success: true, message: 'Primary bank account updated' });
  } catch (error) {
    logger.error('Error in setPrimaryAccountHandler', { error: error.message });
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getSettingsHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const settings = await getSettings(agentId);
    return res.status(200).json({ success: true, data: settings });
  } catch (error) {
    logger.error('Error in getSettingsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const updateSettingsHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const settings = await updateSettings(agentId, req.body);
    return res.status(200).json({ success: true, message: 'Settings updated', data: settings });
  } catch (error) {
    logger.error('Error in updateSettingsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: error.message });
  }
};
