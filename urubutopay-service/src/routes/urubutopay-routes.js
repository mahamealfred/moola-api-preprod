import express from 'express';
import * as ctrl from '../controllers/urubutopay-controller.js';
import { validateApiKey } from '../middleware/urubutopayAuth.js';
import { validateBearer } from '../middleware/validateBearer.js';

const router = express.Router();

// Authentication for webhook (UrubutoPay will call this to get Bearer token)
router.post('/auth/authenticate', ctrl.authenticate);

// Payer validation (requires Bearer token provided by UrubutoPay)
router.post('/payer/verify', validateBearer, ctrl.payerVerify);

// Public APIs (require API key)
router.post('/api/v2/payment/initiate', validateApiKey, ctrl.initiatePayment);
router.post('/api/v2/payment/transaction/status', validateApiKey, ctrl.transactionStatus);
router.post('/api/v2/payment/account-holder/validate', validateApiKey, ctrl.validateAccountHolder);
router.post('/api/v2/payment/account-holder/detail', validateApiKey, ctrl.accountHolderDetail);

// Callback endpoint for UrubutoPay to send payment callbacks/notifications
router.post('/webhook/callback', ctrl.webhookCallback);
// Payment notification (successful / pending settlement)
router.post('/webhook/payment/notification', validateBearer, ctrl.paymentNotification);
// Immediate payment callback after payment initiated (pending/failed/success)
router.post('/webhook/payment/callback', validateBearer, ctrl.paymentCallback);
// Reversal / canceled payment notification
router.post('/webhook/payment/reversal', validateBearer, ctrl.reversalNotification);

export default router;
