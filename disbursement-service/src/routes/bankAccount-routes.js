import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import {
  registerBankAccountHandler,
  getBankAccountsHandler,
  getBankAccountHandler,
  verifyBankAccountHandler,
  updateBankAccountHandler,
  deleteBankAccountHandler,
  setPrimaryAccountHandler,
  getSettingsHandler,
  updateSettingsHandler,
} from '../controllers/bankAccount-controller.js';

const router = express.Router();

// GET    /api/bank-accounts              — list all for authenticated agent
router.get('/', authenticateToken, getBankAccountsHandler);

// POST   /api/bank-accounts              — register a new bank account
router.post('/', authenticateToken, registerBankAccountHandler);

// GET    /api/bank-accounts/settings     — get disbursement settings
router.get('/settings', authenticateToken, getSettingsHandler);

// PATCH  /api/bank-accounts/settings     — update settings
router.patch('/settings', authenticateToken, updateSettingsHandler);

// GET    /api/bank-accounts/:id          — single account
router.get('/:id', authenticateToken, getBankAccountHandler);

// PATCH  /api/bank-accounts/:id          — update account details
router.patch('/:id', authenticateToken, updateBankAccountHandler);

// DELETE /api/bank-accounts/:id          — deactivate account
router.delete('/:id', authenticateToken, deleteBankAccountHandler);

// POST   /api/bank-accounts/:id/verify   — verify via provider NameLookup
router.post('/:id/verify', authenticateToken, verifyBankAccountHandler);

// POST   /api/bank-accounts/:id/primary  — set as primary
router.post('/:id/primary', authenticateToken, setPrimaryAccountHandler);

export default router;
