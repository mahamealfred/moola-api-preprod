import express from 'express';
import {
  registerSubscription,
  listSubscriptions,
  removeSubscription,
  listDeliveryLogs,
} from '../controllers/webhook-controller.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// POST /api/webhooks/subscriptions — register a callbackUrl to receive disbursement status updates
router.post('/subscriptions', authenticateToken, registerSubscription);

// GET /api/webhooks/subscriptions — list subscriptions
router.get('/subscriptions', authenticateToken, listSubscriptions);

// DELETE /api/webhooks/subscriptions/:clientId — deactivate subscription
router.delete('/subscriptions/:clientId', authenticateToken, removeSubscription);

// GET /api/webhooks/delivery-logs — view delivery attempt history
router.get('/delivery-logs', authenticateToken, listDeliveryLogs);

export default router;
