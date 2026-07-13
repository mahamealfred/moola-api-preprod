import express from 'express';
import { authenticateToken, authenticateSSE } from '../middleware/authMiddleware.js';
import {
  initiateDisbursementHandler,
  getDisbursementHandler,
  getAgentDisbursementsHandler,
  getAllDisbursementsHandler,
  getDisbursementLogsHandler,
  checkAzampayBalanceHandler,
  nameLookupHandler,
  statusStreamHandler,
} from '../controllers/disbursement-controller.js';

const router = express.Router();

// POST /api/disbursements/initiate — start a new disbursement
router.post('/initiate', authenticateToken, initiateDisbursementHandler);

// POST /api/disbursements/name-lookup — resolve recipient before paying
router.post('/name-lookup', authenticateToken, nameLookupHandler);

// GET  /api/disbursements/balance — check provider disbursement balance
router.get('/balance', authenticateToken, checkAzampayBalanceHandler);

// GET  /api/disbursements/agent — agent's own disbursements
router.get('/agent', authenticateToken, getAgentDisbursementsHandler);

// GET  /api/disbursements — all disbursements (admin)
router.get('/', getAllDisbursementsHandler);

// SSE stream — must come before /:id to avoid shadowing
router.get('/:id/status-stream', authenticateSSE, statusStreamHandler);

// GET  /api/disbursements/:id/logs — audit trail
router.get('/:id/logs', authenticateToken, getDisbursementLogsHandler);

// GET  /api/disbursements/:id — single disbursement
router.get('/:id', authenticateToken, getDisbursementHandler);

export default router;
