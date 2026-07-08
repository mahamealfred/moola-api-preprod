import axios from 'axios';
import crypto from 'crypto';
import logger from '../utils/logger.js';
import sequelize from '../db/config.js';

const SIGNING_SECRET = process.env.WEBHOOK_SIGNING_SECRET;
const MAX_RETRIES = parseInt(process.env.WEBHOOK_MAX_RETRIES || '5');

/**
 * Sign the outbound payload with HMAC-SHA256 so clients can verify authenticity.
 * Uses the per-client secret when provided, falls back to the global signing secret.
 */
const signPayload = (payload, secret = SIGNING_SECRET) => {
  if (!secret) return null;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
};

/**
 * Build the webhook payload sent to the client's callbackUrl.
 */
const buildWebhookPayload = (transaction, event) => ({
  event,
  timestamp: new Date().toISOString(),
  data: {
    referenceId: transaction.referenceId,
    operationReferenceId: transaction.operationReferenceId,
    provider: transaction.provider,
    customerAccountNumber: transaction.customerAccountNumber,
    customerName: transaction.customerName,
    currencyCode: transaction.currencyCode,
    amount: transaction.amount,
    status: transaction.status,
    message: transaction.message,
    agentId: transaction.agentId,
    transactionId: transaction.transactionId,
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
  },
});

/**
 * Create a delivery log record before attempting delivery.
 */
const createDeliveryLog = async (referenceId, callbackUrl, event, payload) => {
  const result = await sequelize.query(
    `INSERT INTO webhook_delivery_log
       (referenceId, callbackUrl, event, payload, deliveryStatus, attemptCount, maxAttempts, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, 'pending', 0, ?, NOW(), NOW())`,
    { replacements: [referenceId, callbackUrl, event, JSON.stringify(payload), MAX_RETRIES], type: sequelize.QueryTypes.INSERT }
  );
  return result[0]; // insertId
};

/**
 * Update delivery log after an attempt.
 */
const updateDeliveryLog = async (logId, { httpStatus, responseBody, deliveryStatus, nextRetryAt }) => {
  await sequelize.query(
    `UPDATE webhook_delivery_log
     SET httpStatus = ?, responseBody = ?, deliveryStatus = ?, nextRetryAt = ?,
         attemptCount = attemptCount + 1, lastAttemptAt = NOW(), updatedAt = NOW()
     WHERE id = ?`,
    { replacements: [httpStatus, responseBody, deliveryStatus, nextRetryAt || null, logId], type: sequelize.QueryTypes.UPDATE }
  );
};

/**
 * Deliver the webhook to a callbackUrl.
 * `secret` — per-client secret for signing; falls back to global SIGNING_SECRET.
 * Returns true on success, false on failure.
 */
const deliverWebhook = async (logId, callbackUrl, payloadObj, secret = null) => {
  const payloadStr = JSON.stringify(payloadObj);
  const signature = signPayload(payloadStr, secret || SIGNING_SECRET);

  const headers = {
    'Content-Type': 'application/json',
    'X-Moola-Event': payloadObj.event,
    'X-Moola-Timestamp': payloadObj.timestamp,
  };
  if (signature) headers['X-Moola-Signature'] = signature;

  try {
    const response = await axios.post(callbackUrl, payloadObj, { headers, timeout: 15000 });

    await updateDeliveryLog(logId, {
      httpStatus: response.status,
      responseBody: JSON.stringify(response.data).slice(0, 1000),
      deliveryStatus: 'delivered',
      nextRetryAt: null,
    });

    logger.info('Webhook delivered', { logId, callbackUrl, status: response.status });
    return true;
  } catch (error) {
    const httpStatus = error.response?.status || null;
    const responseBody = JSON.stringify(error.response?.data || error.message).slice(0, 1000);

    // Calculate exponential back-off for next retry (checked by webhookRetryJob)
    const row = await sequelize.query(
      'SELECT attemptCount, maxAttempts FROM webhook_delivery_log WHERE id = ? LIMIT 1',
      { replacements: [logId], type: sequelize.QueryTypes.SELECT }
    );
    const attempt = (row[0]?.attemptCount || 0) + 1;
    const maxAttempts = row[0]?.maxAttempts || MAX_RETRIES;
    const exhausted = attempt >= maxAttempts;

    const delayMs = Math.min(1000 * Math.pow(2, attempt), 3600000); // max 1h
    const nextRetryAt = exhausted ? null : new Date(Date.now() + delayMs).toISOString().slice(0, 19).replace('T', ' ');

    await updateDeliveryLog(logId, {
      httpStatus,
      responseBody,
      deliveryStatus: exhausted ? 'failed' : 'pending',
      nextRetryAt,
    });

    logger.warn('Webhook delivery failed', { logId, callbackUrl, httpStatus, attempt, exhausted });
    return false;
  }
};

/**
 * Send a webhook for a status change event.
 * Called by the background status checker after updating a transaction.
 */
export const sendWebhook = async (transaction, event) => {
  const callbackUrl = transaction.callbackUrl;
  if (!callbackUrl) return;

  try {
    const payload = buildWebhookPayload(transaction, event);
    const logId = await createDeliveryLog(transaction.referenceId, callbackUrl, event, payload);
    await deliverWebhook(logId, callbackUrl, payload);
  } catch (error) {
    logger.error('Error in sendWebhook', { referenceId: transaction.referenceId, error: error.message });
  }
};

/**
 * Retry all pending webhook deliveries whose nextRetryAt is in the past.
 * Called by webhookRetryJob on a schedule.
 */
export const retryPendingWebhooks = async () => {
  const rows = await sequelize.query(
    `SELECT id, referenceId, callbackUrl, event, payload, attemptCount, maxAttempts
     FROM webhook_delivery_log
     WHERE deliveryStatus = 'pending'
       AND (nextRetryAt IS NULL OR nextRetryAt <= NOW())
     LIMIT 20`,
    { type: sequelize.QueryTypes.SELECT }
  );

  if (!rows.length) return;

  logger.info(`Retrying ${rows.length} pending webhook deliveries`);

  for (const row of rows) {
    try {
      const payloadObj = JSON.parse(row.payload);

      // Re-fetch the subscriber's signing secret so retries are signed identically to the first attempt
      const [sub] = await sequelize.query(
        'SELECT secret FROM webhook_subscription WHERE callbackUrl = ? AND active = 1 LIMIT 1',
        { replacements: [row.callbackUrl], type: sequelize.QueryTypes.SELECT }
      );
      const secret = sub?.secret || null;

      await deliverWebhook(row.id, row.callbackUrl, payloadObj, secret);
      await new Promise((r) => setTimeout(r, 300));
    } catch (err) {
      logger.error('Error retrying webhook', { id: row.id, error: err.message });
    }
  }
};

/**
 * Register or update a webhook subscription for a client.
 */
export const upsertWebhookSubscription = async ({ clientId, clientName, callbackUrl, secret, events }) => {
  await sequelize.query(
    `INSERT INTO webhook_subscription (clientId, clientName, callbackUrl, secret, events, active, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       clientName = VALUES(clientName),
       callbackUrl = VALUES(callbackUrl),
       secret = VALUES(secret),
       events = VALUES(events),
       active = 1,
       updatedAt = NOW()`,
    { replacements: [clientId, clientName || null, callbackUrl, secret, events || 'collection.success,collection.failed'], type: sequelize.QueryTypes.INSERT }
  );
};

export const getWebhookSubscriptions = async (clientId = null) => {
  let query = 'SELECT id, clientId, clientName, callbackUrl, events, active, createdAt, updatedAt FROM webhook_subscription WHERE active = 1';
  const replacements = [];
  if (clientId) {
    query += ' AND clientId = ?';
    replacements.push(clientId);
  }
  return sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });
};

export const deleteWebhookSubscription = async (clientId) => {
  await sequelize.query(
    'UPDATE webhook_subscription SET active = 0, updatedAt = NOW() WHERE clientId = ?',
    { replacements: [clientId], type: sequelize.QueryTypes.UPDATE }
  );
};

/**
 * Broadcast a resolved transaction event to ALL registered, active webhook subscribers.
 * Each subscriber is signed with their own per-client secret and logged independently.
 * This runs alongside sendWebhook (which targets only the per-transaction callbackUrl).
 */
export const broadcastToSubscribers = async (transaction, event) => {
  let subscribers;
  try {
    subscribers = await sequelize.query(
      `SELECT id, clientId, callbackUrl, secret
       FROM webhook_subscription
       WHERE active = 1 AND FIND_IN_SET(?, events) > 0`,
      { replacements: [event], type: sequelize.QueryTypes.SELECT }
    );
  } catch (err) {
    logger.error('broadcastToSubscribers: failed to fetch subscribers', { event, error: err.message });
    return;
  }

  logger.info('broadcastToSubscribers: subscriber lookup', {
    event,
    referenceId: transaction.referenceId,
    found: subscribers.length,
    perTransactionCallbackUrl: transaction.callbackUrl || null,
  });

  if (!subscribers.length) return;

  logger.info(`Broadcasting ${event} to ${subscribers.length} registered subscriber(s)`, {
    referenceId: transaction.referenceId,
  });

  const payload = buildWebhookPayload(transaction, event);

  for (const sub of subscribers) {
    // Skip if this subscriber's callbackUrl is the same as the per-transaction one
    // (it would get a duplicate delivery)
    if (sub.callbackUrl === transaction.callbackUrl) continue;

    try {
      const logId = await createDeliveryLog(transaction.referenceId, sub.callbackUrl, event, payload);
      await deliverWebhook(logId, sub.callbackUrl, payload, sub.secret);
      await new Promise((r) => setTimeout(r, 100));
    } catch (err) {
      logger.error('broadcastToSubscribers: delivery error', { clientId: sub.clientId, error: err.message });
    }
  }
};

export const getDeliveryLogs = async (referenceId = null, limit = 50, offset = 0) => {
  let query = `SELECT id, referenceId, callbackUrl, event, httpStatus, deliveryStatus,
    attemptCount, maxAttempts, nextRetryAt, lastAttemptAt, createdAt, updatedAt
    FROM webhook_delivery_log WHERE 1=1`;
  const replacements = [];
  if (referenceId) { query += ' AND referenceId = ?'; replacements.push(referenceId); }
  query += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
  replacements.push(limit, offset);
  return sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });
};
