import logger from '../utils/logger.js';
import crypto from 'crypto';
import {
  upsertWebhookSubscription,
  getWebhookSubscriptions,
  deleteWebhookSubscription,
  getDeliveryLogs,
} from '../services/webhookService.js';

/**
 * POST /api/webhooks/subscriptions
 * Register or update a client webhook subscription.
 * The client provides their callbackUrl and the events they want to receive.
 */
export const registerSubscription = async (req, res) => {
  try {
    const { clientId, clientName, callbackUrl, events } = req.body;

    if (!clientId || !callbackUrl) {
      return res.status(400).json({ success: false, message: 'clientId and callbackUrl are required' });
    }

    // Validate URL format
    try { new URL(callbackUrl); } catch (_) {
      return res.status(400).json({ success: false, message: 'callbackUrl must be a valid URL' });
    }

    // Generate a signing secret for this client to verify incoming webhook payloads
    const secret = crypto.randomBytes(32).toString('hex');

    await upsertWebhookSubscription({ clientId, clientName, callbackUrl, secret, events });

    logger.info('Disbursement webhook subscription registered', { clientId, callbackUrl });

    return res.status(201).json({
      success: true,
      message: 'Webhook subscription registered successfully',
      data: {
        clientId,
        callbackUrl,
        events: events || 'disbursement.completed,disbursement.failed',
        secret,
        note: 'Store this secret securely. Use it to verify the X-Moola-Signature header on incoming webhooks.',
      },
    });
  } catch (error) {
    logger.error('Error registering webhook subscription', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

/**
 * GET /api/webhooks/subscriptions
 * List all webhook subscriptions (admin) or for a specific clientId.
 */
export const listSubscriptions = async (req, res) => {
  try {
    const { clientId } = req.query;
    const subscriptions = await getWebhookSubscriptions(clientId || null);
    return res.status(200).json({ success: true, count: subscriptions.length, data: subscriptions });
  } catch (error) {
    logger.error('Error listing webhook subscriptions', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

/**
 * DELETE /api/webhooks/subscriptions/:clientId
 * Deactivate a webhook subscription.
 */
export const removeSubscription = async (req, res) => {
  try {
    const { clientId } = req.params;
    if (!clientId) {
      return res.status(400).json({ success: false, message: 'clientId is required' });
    }
    await deleteWebhookSubscription(clientId);
    return res.status(200).json({ success: true, message: 'Webhook subscription deactivated' });
  } catch (error) {
    logger.error('Error removing webhook subscription', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

/**
 * GET /api/webhooks/delivery-logs
 * View delivery logs, optionally filtered by referenceId.
 */
export const listDeliveryLogs = async (req, res) => {
  try {
    const { referenceId, limit = 50, offset = 0 } = req.query;
    const logs = await getDeliveryLogs(referenceId || null, parseInt(limit), parseInt(offset));
    return res.status(200).json({
      success: true,
      count: logs.length,
      data: logs,
      pagination: { limit: parseInt(limit), offset: parseInt(offset) },
    });
  } catch (error) {
    logger.error('Error listing delivery logs', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};
