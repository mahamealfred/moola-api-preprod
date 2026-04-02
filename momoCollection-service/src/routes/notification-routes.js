import express from 'express';
import {
  receiveCallback,
  getCallback,
  getCallbacks,
  updateCallbackStatus,
} from '../controllers/notification-controller.js';
import { authenticateCallback, requireAuth } from '../middleware/authMiddleware.js';

const router = express.Router();

/**
 * POST /callback
 * Receive callback notification from payment provider
 * 
 * Authentication Methods (choose one):
 * 1. HMAC Signature (Recommended):
 *    - Header: X-Signature: <hmac-sha256-signature>
 *    - Header: Content-Type: application/json
 * 
 * 2. Bearer Token:
 *    - Header: Authorization: Bearer <your-token>
 * 
 * 3. API Key:
 *    - Header: X-API-Key: <your-api-key>
 */
router.post('/callback', receiveCallback);

/**
 * GET /callbacks
 * Retrieve all callback notifications with optional filtering
 * Requires: Bearer token or API Key
 */
router.get('/callbacks', getCallbacks);

/**
 * GET /callback/:initiatorReferenceId
 * Retrieve a specific callback notification
 * Requires: Bearer token or API Key
 */
router.get('/callback/:initiatorReferenceId', getCallback);

/**
 * PUT /callback/:id/status
 * Update callback notification status
 * Requires: Bearer token or API Key
 */
router.put('/callback/:id/status', updateCallbackStatus);

export default router;
