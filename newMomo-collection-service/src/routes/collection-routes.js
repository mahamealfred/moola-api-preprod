import express from 'express';
import {
  initiateCollection,
  getCollectionByReference,
  getAgentCollections,
  getAllCollectionsHandler,
  updateCollectionStatusHandler,
  checkTransactionStatusHandler,
  statusStreamHandler,
  getTransactionLogsHandler,
} from '../controllers/collection-controller.js';
import { authenticateToken, authenticateSSE } from '../middleware/authMiddleware.js';
import { resetCircuitBreaker } from '../jobs/transactionStatusChecker.js';

const router = express.Router();

// POST /api/collection/initiate — start a new MoMo collection
router.post('/initiate', authenticateToken, initiateCollection);

// POST /api/collection/admin/reset-circuit — force-reset provider circuit breaker
router.post('/admin/reset-circuit', authenticateToken, (_req, res) => {
  resetCircuitBreaker();
  res.json({ success: true, message: 'Provider circuit breaker reset — status polling resumed' });
});

// GET /api/collection/agent/transactions — all transactions for authenticated agent
router.get('/agent/transactions', authenticateToken, getAgentCollections);

// GET /api/collection — all transactions (admin, with filters)
router.get('/', getAllCollectionsHandler);

// GET /api/collection/:referenceId/status-stream — SSE real-time status push
// Must come before /:referenceId to avoid route shadowing
router.get('/:referenceId/status-stream', authenticateSSE, statusStreamHandler);

// GET /api/collection/:referenceId/logs — staging audit trail
router.get('/:referenceId/logs', authenticateToken, getTransactionLogsHandler);

// GET /api/collection/:referenceId — single transaction by referenceId
router.get('/:referenceId', authenticateToken, getCollectionByReference);

// PATCH /api/collection/:referenceId/status — manual status update
router.patch('/:referenceId/status', authenticateToken, updateCollectionStatusHandler);

// POST /api/collection/:referenceId/check-status — resolve from collection_notification table
router.post('/:referenceId/check-status', authenticateToken, checkTransactionStatusHandler);

export default router;
