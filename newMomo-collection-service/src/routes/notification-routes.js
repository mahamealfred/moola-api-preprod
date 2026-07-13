import express from 'express';
import { receiveCallback } from '../controllers/notification-controller.js';

const router = express.Router();

// POST /api/notification/callback — inbound callback from the payment provider
router.post('/callback', receiveCallback);

// /new-callback kept as an alias to the same handler — some gateway configs
// may still route the provider's real callback here. Not a separate implementation.
router.post('/new-callback', receiveCallback);

export default router;
