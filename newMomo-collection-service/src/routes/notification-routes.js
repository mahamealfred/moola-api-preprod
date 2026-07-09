import express from 'express';
import { receiveCallback, receiveNewCallback } from '../controllers/notification-controller.js';

const router = express.Router();

// POST /api/collection/notification/callback — inbound callback from AzamPay
router.post('/callback', receiveCallback);

// POST /api/collection/notification/new-callback — inbound callback from new collection provider
router.post('/new-callback', receiveNewCallback);

export default router;
