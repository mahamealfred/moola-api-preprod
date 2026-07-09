import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { sendWebhook } from '../services/webhookService.js';
import { notifySSEClients } from '../utils/sseConnections.js';
import { processResolvedTransaction } from '../jobs/transactionStatusChecker.js';
import { addLog, STAGE } from '../utils/transactionLog.js';

/**
 * POST /api/collection/notification/callback
 * Inbound push callback from AzamPay (payment provider → this service).
 *
 * AzamPay payload fields:
 *   initiatorReferenceId — matches our referenceId
 *   status               — "success" | "failed" | "FAILED" | etc.
 *   message              — human-readable message
 *   operator             — provider name
 *   amount, fspReferenceId, pgReferenceId, additionalProperties
 */
export const receiveCallback = async (req, res) => {
  // Acknowledge immediately — AzamPay will retry if it doesn't get a 2xx quickly
  res.status(201).json({ success: true, message: 'Callback received' });

  // Process asynchronously so the ack is never blocked
  processCallbackAsync(req.body).catch(err =>
    logger.error('Error in background callback processing', { error: err.message })
  );
};

/**
 * POST /api/collection/notification/new-callback
 * Inbound push callback from the new collection provider.
 *
 * Payload fields:
 *   reference            — matches new_money_collection.referenceId
 *   transactionstatus    — "success" | "failed" | etc.
 *   message, operator, amount
 *   externalreference, mnoreference, transid, utilityref, msisdn
 *   user, clientId, submerchantAcc, signature, additionalProperties
 *   password             — used for auth only, never stored
 */
export const receiveNewCallback = async (req, res) => {
  res.status(201).json({ success: true, message: 'Callback received' });

  processNewCallbackAsync(req.body).catch(err =>
    logger.error('Error in background new callback processing', { error: err.message })
  );
};

const processNewCallbackAsync = async (callbackData) => {
  const referenceId = callbackData.reference;

  logger.info('Processing inbound new collection callback', {
    referenceId,
    transactionstatus: callbackData.transactionstatus,
    operator: callbackData.operator,
    transid: callbackData.transid,
  });

  // 1. Store raw callback — password is intentionally excluded
  try {
    await sequelize.query(
      `INSERT INTO new_collection_notification
         (\`reference\`, externalreference, mnoreference, transid, utilityref,
          amount, transactionstatus, message, operator, msisdn,
          \`user\`, clientId, submerchantAcc, signature, additionalProperties,
          receivedAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         transactionstatus = VALUES(transactionstatus),
         message           = VALUES(message),
         additionalProperties = VALUES(additionalProperties),
         updatedAt         = NOW()`,
      {
        replacements: [
          referenceId                                        || null,
          callbackData.externalreference                     || null,
          callbackData.mnoreference                          || null,
          callbackData.transid                               || null,
          callbackData.utilityref                            || null,
          callbackData.amount                                || null,
          callbackData.transactionstatus                     || null,
          callbackData.message                               || null,
          callbackData.operator                              || null,
          callbackData.msisdn                                || null,
          callbackData.user                                  || null,
          callbackData.clientId                              || null,
          callbackData.submerchantAcc                        || null,
          callbackData.signature                             || null,
          JSON.stringify(callbackData.additionalProperties || {}),
        ],
        type: sequelize.QueryTypes.INSERT,
      }
    );
  } catch (err) {
    logger.warn('Failed to store new callback notification', { referenceId, error: err.message });
  }

  if (!referenceId) {
    logger.warn('New callback missing reference — cannot update transaction');
    return;
  }

  // 2. Look up the transaction
  const [tx] = await sequelize.query(
    'SELECT * FROM new_money_collection WHERE referenceId = ? LIMIT 1',
    { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
  );

  if (!tx) {
    logger.warn('New callback received for unknown reference', { referenceId });
    return;
  }

  if (tx.status !== 'pending') {
    logger.info('Transaction already resolved — ignoring duplicate new callback', { referenceId, currentStatus: tx.status });
    return;
  }

  // 3. Map provider status → our status
  const raw = (callbackData.transactionstatus || '').toLowerCase();
  let newStatus = null;
  if (raw === 'success' || raw === 'successful' || raw === 'completed') {
    newStatus = 'success';
  } else if (raw === 'failed' || raw === 'failure' || raw === 'cancelled' || raw === 'canceled' || raw === 'rejected') {
    newStatus = 'failed';
  }

  if (!newStatus) {
    logger.info('New callback status still pending — no action taken', { referenceId, raw });
    notifySSEClients(referenceId, {
      referenceId,
      status: 'pending',
      message: callbackData.message || 'Payment is being processed',
      callbackReceived: true,
    });
    return;
  }

  // 4. Process the resolved transaction (credit agent + update DB + webhook + SSE)
  await processResolvedTransaction(tx, newStatus, callbackData.message || '', callbackData);
};

const processCallbackAsync = async (callbackData) => {
  const referenceId = callbackData.initiatorReferenceId;

  logger.info('Processing inbound AzamPay callback', {
    referenceId,
    status: callbackData.status,
    operator: callbackData.operator,
  });

  addLog(referenceId, STAGE.CALLBACK_RECEIVED,
    `AzamPay push callback received — status: ${callbackData.status || 'unknown'} (${callbackData.operator || ''})`,
    { status: callbackData.status, operator: callbackData.operator, fspReferenceId: callbackData.fspReferenceId }
  );

  // 1. Store raw callback
  try {
    await sequelize.query(
      `INSERT INTO collection_notification
         (initiatorReferenceId, fspReferenceId, pgReferenceId,
          amount, status, message, operator, additionalProperties,
          receivedAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         status = VALUES(status),
         message = VALUES(message),
         additionalProperties = VALUES(additionalProperties),
         updatedAt = NOW()`,
      {
        replacements: [
          referenceId || null,
          callbackData.fspReferenceId || null,
          callbackData.pgReferenceId || null,
          callbackData.amount || null,
          callbackData.status || null,
          callbackData.message || null,
          callbackData.operator || null,
          JSON.stringify(callbackData),
        ],
        type: sequelize.QueryTypes.INSERT,
      }
    );
  } catch (err) {
    logger.warn('Failed to store callback notification', { referenceId, error: err.message });
  }

  if (!referenceId) {
    logger.warn('Callback missing initiatorReferenceId — cannot update transaction');
    return;
  }

  // 2. Look up the transaction
  const [tx] = await sequelize.query(
    'SELECT * FROM new_money_collection WHERE referenceId = ? LIMIT 1',
    { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
  );

  if (!tx) {
    logger.warn('Callback received for unknown referenceId', { referenceId });
    return;
  }

  if (tx.status !== 'pending') {
    logger.info('Transaction already resolved — ignoring duplicate callback', { referenceId, currentStatus: tx.status });
    return;
  }

  // 3. Map AzamPay status to our status
  const raw = (callbackData.status || '').toLowerCase();
  let newStatus = null;
  if (raw === 'success' || raw === 'successful' || raw === 'completed') {
    newStatus = 'success';
  } else if (raw === 'failed' || raw === 'failure' || raw === 'cancelled' || raw === 'canceled' || raw === 'rejected') {
    newStatus = 'failed';
  }

  if (!newStatus) {
    logger.info('Callback status still pending — no action taken', { referenceId, raw });
    // Still notify SSE clients so the frontend knows we got a callback but it's pending
    notifySSEClients(referenceId, {
      referenceId,
      status: 'pending',
      message: callbackData.message || 'Payment is being processed',
      callbackReceived: true,
    });
    return;
  }

  // 4. Process the resolved transaction (credit agent + update DB + fire outbound webhook + SSE)
  await processResolvedTransaction(tx, newStatus, callbackData.message || '', callbackData);
};
