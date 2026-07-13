import express from 'express';
import { receiveDisbursementCallback } from '../controllers/notification-controller.js';

const router = express.Router();

/**
 * POST /api/notification/callback
 * Provider settlement callbacks — authenticated via Bearer secret from the merchant portal.
 */
router.post('/callback', (req, res, next) => {
  const expected = `Bearer ${process.env.AZAMPAY_DISB_CALLBACK_SECRET}`;
  const provided  = req.headers['authorization'] || '';
  if (process.env.AZAMPAY_DISB_CALLBACK_SECRET && provided !== expected) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  next();
}, receiveDisbursementCallback);

export default router;
