import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { notifySSEClients } from '../utils/sseConnections.js';
import { processResolvedTransaction } from '../jobs/transactionStatusChecker.js';
import { addLog, STAGE } from '../utils/transactionLog.js';

/**
 * POST /api/notification/callback
 * Inbound push callback from the payment provider → this service.
 *
 * Two payload shapes are accepted here:
 *
 *   Provider shape:
 *     initiatorReferenceId — matches our referenceId
 *     status               — "success" | "failed" | "FAILED" | etc.
 *     message, operator, amount, fspReferenceId, pgReferenceId, additionalProperties
 *
 *   Mock/MTN provider shape:
 *     utilityref            — matches our referenceId
 *     reference, externalreference, transid — the provider's own transaction id (all identical)
 *     transactionstatus     — "success" | "failed" | etc.
 *     message, operator, amount, mnoreference, msisdn
 *     user, clientId, submerchantAcc, signature, additionalProperties
 *     password              — used for auth only, never stored
 */
export const receiveCallback = async (req, res) => {
  // Acknowledge immediately — the provider will retry if it doesn't get a 2xx quickly
  res.status(201).json({ success: true, message: 'Callback received' });

  // Process asynchronously so the ack is never blocked
  processCallbackAsync(req.body).catch(err =>
    logger.error('Error in background callback processing', { error: err.message })
  );
};

const processCallbackAsync = async (callbackData) => {
  // Our merchant reference: the provider sends it as initiatorReferenceId; the mock/MTN
  // provider shape sends it as utilityref (its `reference`/`externalreference`/`transid`
  // are all the provider's own transaction id, not ours).
  const referenceId = callbackData.initiatorReferenceId || callbackData.utilityref || callbackData.reference;
  const rawStatus = callbackData.status || callbackData.transactionstatus;
  const fspReferenceId = callbackData.fspReferenceId || callbackData.reference || null;
  const pgReferenceId = callbackData.pgReferenceId || callbackData.transid || null;

  logger.info('Processing inbound collection callback', {
    referenceId,
    status: rawStatus,
    operator: callbackData.operator,
  });

  addLog(referenceId, STAGE.CALLBACK_RECEIVED,
    `Push callback received — status: ${rawStatus || 'unknown'} (${callbackData.operator || ''})`,
    { status: rawStatus, operator: callbackData.operator, fspReferenceId }
  );

  // 1. Store raw callback — password (if present) is intentionally excluded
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
          fspReferenceId,
          pgReferenceId,
          callbackData.amount || null,
          rawStatus || null,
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
    logger.warn('Callback missing referenceId (initiatorReferenceId/utilityref/reference) — cannot update transaction');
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

  // 3. Map provider status → our status
  const raw = (rawStatus || '').toLowerCase();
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
