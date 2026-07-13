import axios from 'axios';
import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { initiateMoneyCollection, fetchAzampayTransactionStatus } from '../services/collectionService.js';
import { sendWebhook, broadcastToSubscribers } from '../services/webhookService.js';
import { resolveAgentFee } from '../services/serviceFeeService.js';
import { notifySSEClients } from '../utils/sseConnections.js';
import { addLog, STAGE } from '../utils/transactionLog.js';

const CYCLOS_URL        = process.env.CYCLOS_URL;
const TOPUPUSER_USERNAME = process.env.TOPUPUSER_USERNAME;
const TOPUPUSER_PASS    = process.env.TOPUPUSER_PASS;

// ─── Fallback interval ────────────────────────────────────────────────────────
// Every 30s we scan for pending transactions and try both resolution paths.
// Path 1 (push callback) is instant — this job is only the safety net.
const FALLBACK_INTERVAL_MS = 30_000;
let checkerRunning = false;

// ─── Status mapping ───────────────────────────────────────────────────────────
/** Normalise any provider status string → 'success' | 'failed' | null */
const mapStatus = (raw = '') => {
  const s = raw.toLowerCase();
  if (s === 'success' || s === 'successful' || s === 'completed') return 'success';
  if (s === 'failed' || s === 'failure' || s === 'cancelled' || s === 'canceled' || s === 'rejected') return 'failed';
  return null;
};

// ─── Circuit breaker (provider status API) ───────────────────────────────────
// Opens after 3 consecutive failures.
// Cooldown uses exponential backoff so a consistently-down server
// gets retried less and less often:
//   failures 3-5   →  30s
//   failures 6-8   →  60s
//   failures 9-11  →  120s
//   failures 12+   →  300s (5 min cap)
// 429 responses force open for 60s minimum.
const circuit = {
  failures:      0,
  openUntil:     null,
  THRESHOLD:     3,
  BASE_MS:       30_000,   // 30s base cooldown
  MAX_MS:        300_000,  // 5 min cap
  RATE_LIMIT_MS: 60_000,   // 60s when provider returns 429
};

const circuitIsOpen = () => {
  if (!circuit.openUntil) return false;
  if (Date.now() >= circuit.openUntil) {
    circuit.openUntil = null;
    logger.info('Provider circuit breaker: half-open — allowing probe');
    return false;
  }
  return true;
};

const recordSuccess = () => { circuit.failures = 0; circuit.openUntil = null; };

const recordFailure = (overrideCooldownMs = null) => {
  circuit.failures += 1;
  if (circuit.failures >= circuit.THRESHOLD) {
    // Exponential backoff: double every 3 additional failures
    const tier   = Math.floor((circuit.failures - circuit.THRESHOLD) / 3);
    const backoff = Math.min(circuit.BASE_MS * Math.pow(2, tier), circuit.MAX_MS);
    const cooldown = overrideCooldownMs != null
      ? Math.max(overrideCooldownMs, backoff)
      : backoff;
    circuit.openUntil = Date.now() + cooldown;
    logger.warn('Provider circuit breaker OPEN', {
      failures:    circuit.failures,
      cooldownSec: cooldown / 1000,
      resumesAt:   new Date(circuit.openUntil).toISOString(),
    });
  }
};

/** Force-reset the circuit breaker (call from admin endpoint if the provider recovers). */
export const resetCircuitBreaker = () => {
  circuit.failures  = 0;
  circuit.openUntil = null;
  logger.info('Provider circuit breaker manually reset');
};

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Read the most recent provider push-callback row from collection_notification. */
const getNotificationFromPushCallback = async (referenceId) => {
  const [row] = await sequelize.query(
    `SELECT status, message, fspReferenceId, pgReferenceId, amount, operator, additionalProperties
     FROM collection_notification
     WHERE initiatorReferenceId = ?
     ORDER BY receivedAt DESC
     LIMIT 1`,
    { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

/**
 * PATH 2 — Poll the provider's status API directly.
 * Only called when no push callback has arrived yet.
 * Returns { newStatus, message, raw } or null.
 */
const queryAzampayStatusAPI = async (tx) => {
  if (!tx.operationReferenceId || !tx.provider) return null;

  if (circuitIsOpen()) {
    logger.info('Provider status poll skipped — circuit open', {
      referenceId: tx.referenceId,
      resumesAt: new Date(circuit.openUntil).toISOString(),
    });
    return null;
  }

  try {
    logger.info('Querying provider status API (fallback)', {
      referenceId: tx.referenceId,
      operationReferenceId: tx.operationReferenceId,
      provider: tx.provider,
    });

    const data = await fetchAzampayTransactionStatus(tx.operationReferenceId, tx.provider);
    recordSuccess();

    // The provider's real response has transactionStatus/message at the top level;
    // its own `data.data` field is `null` here, so check top-level first.
    const statusRaw = data?.transactionStatus || data?.data?.transactionStatus || data?.status || data?.data?.status || '';
    const message   = data?.message || data?.data?.message || '';
    const newStatus = mapStatus(statusRaw);

    logger.info('Provider status API response', {
      referenceId: tx.referenceId,
      statusRaw,
      newStatus: newStatus || 'still-pending',
    });

    if (newStatus) {
      addLog(tx.referenceId, STAGE.STATUS_API_CHECKED,
        `Provider status API returned: ${newStatus} — ${message || statusRaw}`,
        { statusRaw, newStatus }
      );
    } else {
      addLog(tx.referenceId, STAGE.STATUS_API_PENDING,
        `Provider status API: still pending (${statusRaw || 'no status'})`,
        { statusRaw }
      );
    }

    return newStatus ? { newStatus, message, raw: data } : null;

  } catch (err) {
    const httpStatus = err.response?.status;
    if (httpStatus === 429) {
      const retryAfter = parseInt(err.response?.headers?.['retry-after'] || '0', 10);
      const cooldown   = retryAfter > 0 ? retryAfter * 1000 : circuit.RATE_LIMIT_MS;
      circuit.failures = circuit.THRESHOLD;
      recordFailure(cooldown);
      const cooldownSec = cooldown / 1000;
      logger.warn('Provider rate limit (429) — circuit open', { referenceId: tx.referenceId, cooldownSec });
      addLog(tx.referenceId, STAGE.CIRCUIT_OPEN, `Provider rate limited (429) — pausing status checks for ${cooldownSec}s`);
    } else {
      recordFailure();
      logger.warn('Provider status API call failed', {
        referenceId:  tx.referenceId,
        error:        err.message,
        httpStatus,
        responseBody: err.response?.data,
      });
      addLog(tx.referenceId, STAGE.STATUS_API_FAILED,
        `Provider status API error: ${err.message}`,
        { httpStatus, failures: circuit.failures }
      );
      // Log circuit open separately the moment it trips
      if (circuit.failures >= circuit.THRESHOLD && circuit.openUntil) {
        const cooldownSec = Math.round((circuit.openUntil - Date.now()) / 1000);
        addLog(tx.referenceId, STAGE.CIRCUIT_OPEN,
          `Circuit breaker opened — status checks paused for ${cooldownSec}s (${circuit.failures} failures)`,
          { failures: circuit.failures, resumesAt: new Date(circuit.openUntil).toISOString() }
        );
      }
    }
    return null;
  }
};

// ─── Agent float credit ───────────────────────────────────────────────────────

export const creditAgentFloatAccount = async (transaction) => {
  try {
    const {
      referenceId, operationReferenceId, agentId, amount,
      currencyCode, provider, customerAccountNumber, customerName, requestPayload,
    } = transaction;

    let transferTypeId = 187;
    try {
      let parsed = requestPayload;
      if (typeof parsed === 'string') parsed = JSON.parse(parsed);
      if (parsed?.additionalProperties?.transferTypeId) transferTypeId = parsed.additionalProperties.transferTypeId;
    } catch (_) {}

    const feeResult = await resolveAgentFee(agentId, amount);
    const amountToCredit = feeResult.netAmount;

    if ((!transferTypeId || transferTypeId === 187) && feeResult.cyclosTransferTypeId) {
      transferTypeId = feeResult.cyclosTransferTypeId;
    }

    logger.info('Fee resolved', {
      referenceId, agentId,
      grossAmount: amount, fee: feeResult.fee, netAmount: amountToCredit,
    });

    const basicAuth = Buffer.from(`${TOPUPUSER_USERNAME}:${TOPUPUSER_PASS}`).toString('base64');

    const response = await axios.post(
      `${CYCLOS_URL}/rest/payments/confirmMemberPayment`,
      {
        toMemberId:    agentId,
        amount:        amountToCredit.toString(),
        transferTypeId,
        currencySymbol: currencyCode || 'Rwf',
        description:   'Corporate collection Top Up Payment',
        customValues: [
          { internalName: 'Date_Time',         fieldId: '129', value: new Date().toISOString().split('T')[0] },
          { internalName: 'Funding_Source',    fieldId: '130', value: provider.toUpperCase() },
          { internalName: 'Operator_Reference',fieldId: '131', value: operationReferenceId || referenceId },
          { internalName: 'Reference_Number',  fieldId: '132', value: referenceId },
          { internalName: 'Customer_Number',   fieldId: '133', value: customerAccountNumber },
          { internalName: 'Customer_Name',     fieldId: '134', value: customerName },
          { internalName: 'Status',            fieldId: '135', value: 'Paid' },
        ],
      },
      { headers: { 'Content-Type': 'application/json', Authorization: `Basic ${basicAuth}` }, timeout: 30_000 }
    );

    return { success: true, transactionId: response.data?.transactionId || response.data?.id };
  } catch (error) {
    logger.error('Error crediting agent float account', { error: error.message, response: error.response?.data });
    return { success: false, error: error.message };
  }
};

export const updateTransactionStatus = async (referenceId, status, message, statusResponse = null, transactionId = null) => {
  await sequelize.query(
    `UPDATE new_money_collection
     SET status = ?, message = ?, responsePayload = ?, transactionId = ?, updatedAt = NOW()
     WHERE referenceId = ?`,
    {
      replacements: [status, message, statusResponse ? JSON.stringify(statusResponse) : null, transactionId, referenceId],
      type: sequelize.QueryTypes.UPDATE,
    }
  );
};

// ─── Core resolution + client notification ────────────────────────────────────

/**
 * Called by BOTH paths once a conclusive status is known.
 *
 *   PATH 1 — provider push callback  → notification-controller → here
 *   PATH 2 — provider status API poll → processPendingTransactions / checkSpecificTransaction → here
 *
 * Steps inside:
 *   1. Guard against double-processing (race between push callback and cron)
 *   2. Update transaction row in DB (status resolved, transactionId not yet known)
 *   3. Notify client via per-transaction callbackUrl  (sendWebhook)          — real-time
 *   4. Notify all registered webhook subscribers      (broadcastToSubscribers) — real-time
 *   5. Push real-time update to open SSE connections  (notifySSEClients)
 *   6. Credit agent float account in the background (on success) — does NOT
 *      block client notification; Cyclos can be slow/unresponsive without
 *      delaying the webhook. Once it completes, the DB row is patched with
 *      the Cyclos transactionId (no second webhook is sent).
 *
 * @param {string} source - 'push_callback' | 'azampay_api' — for logging only
 */
export const processResolvedTransaction = async (tx, newStatus, message, statusResponse = null, source = 'unknown') => {

  // ── Step 1: guard ───────────────────────────────────────────────────────────
  const [fresh] = await sequelize.query(
    'SELECT status FROM new_money_collection WHERE referenceId = ? LIMIT 1',
    { replacements: [tx.referenceId], type: sequelize.QueryTypes.SELECT }
  );

  if (!fresh || fresh.status !== 'pending') {
    logger.info('Transaction already resolved — skipping duplicate', {
      referenceId: tx.referenceId,
      currentStatus: fresh?.status,
      source,
    });
    return;
  }

  logger.info('Resolving transaction', { referenceId: tx.referenceId, newStatus, source });

  // ── Step 2: update DB (transactionId unknown until float credit completes) ──
  await updateTransactionStatus(tx.referenceId, newStatus, message, statusResponse, null);

  const [updatedTx] = await sequelize.query(
    'SELECT * FROM new_money_collection WHERE referenceId = ? LIMIT 1',
    { replacements: [tx.referenceId], type: sequelize.QueryTypes.SELECT }
  );

  const event = newStatus === 'success' ? 'collection.success' : 'collection.failed';
  const txPayload = updatedTx || tx;

  // ── Step 3: notify via per-transaction callbackUrl ──────────────────────────
  if (txPayload.callbackUrl) {
    logger.info('Sending webhook to per-transaction callbackUrl', {
      referenceId: tx.referenceId,
      callbackUrl: txPayload.callbackUrl,
      event,
    });
    await sendWebhook(txPayload, event).catch(err =>
      logger.warn('Per-transaction webhook failed', { referenceId: tx.referenceId, error: err.message })
    );
  }

  // ── Step 4: broadcast to all registered webhook subscribers ─────────────────
  logger.info('Broadcasting to registered webhook subscribers', { referenceId: tx.referenceId, event });
  await broadcastToSubscribers(txPayload, event).catch(err =>
    logger.warn('Subscriber broadcast failed', { referenceId: tx.referenceId, error: err.message })
  );

  // ── Step 5: log resolution + push real-time update via SSE ──────────────────
  const resolvedStage = newStatus === 'success' ? STAGE.RESOLVED_SUCCESS : STAGE.RESOLVED_FAILED;
  addLog(tx.referenceId, resolvedStage,
    newStatus === 'success'
      ? `Payment completed successfully (via ${source})`
      : `Payment failed — ${message || 'customer declined or timed out'} (via ${source})`,
    { source }
  );

  notifySSEClients(tx.referenceId, {
    type:          'status',
    referenceId:   tx.referenceId,
    status:        newStatus,
    message,
    transactionId: null,
    source,
    updatedAt:     new Date().toISOString(),
  });

  logger.info('Transaction resolved and clients notified in real-time', {
    referenceId: tx.referenceId,
    newStatus,
    source,
  });

  // ── Step 6: credit agent float in the background (does not block the above) ─
  if (newStatus === 'success') {
    creditAgentFloatAccount(tx)
      .then(async (credit) => {
        if (credit.success) {
          logger.info('Agent float credited', { referenceId: tx.referenceId, cyclosTransactionId: credit.transactionId });
          addLog(tx.referenceId, STAGE.FLOAT_CREDITED,
            `Agent float account credited — Cyclos txn: ${credit.transactionId}`,
            { cyclosTransactionId: credit.transactionId, agentId: tx.agentId }
          );
          await updateTransactionStatus(tx.referenceId, newStatus, message, statusResponse, credit.transactionId);
        } else {
          logger.warn('Float credit failed', { referenceId: tx.referenceId, error: credit.error });
          addLog(tx.referenceId, STAGE.FLOAT_FAILED, `Float credit failed: ${credit.error}`);
        }
      })
      .catch(err =>
        logger.error('Unhandled error crediting agent float in background', { referenceId: tx.referenceId, error: err.message })
      );
  }
};

// ─── Fallback job ─────────────────────────────────────────────────────────────

/**
 * Runs every 30s. For each pending transaction it tries both resolution paths:
 *
 *   PATH 1 — check collection_notification (provider already pushed a callback)
 *   PATH 2 — if no callback yet, query provider status API directly
 *
 * Both paths feed into processResolvedTransaction → client webhooks + SSE.
 */
const processPendingTransactions = async () => {
  try {
    const pending = await sequelize.query(
      `SELECT referenceId, operationReferenceId, provider, agentId, amount, currencyCode,
              customerAccountNumber, customerName, requestPayload, callbackUrl, createdAt
       FROM new_money_collection
       WHERE status = 'pending'
         AND createdAt >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
         AND createdAt <= DATE_SUB(NOW(), INTERVAL 30 SECOND)
       LIMIT 50`,
      { type: sequelize.QueryTypes.SELECT }
    );

    if (!pending.length) return;

    logger.info(`Fallback checker: ${pending.length} pending transaction(s)`);

    for (const tx of pending) {
      try {

        // No operationReferenceId — provider never acknowledged the checkout → retry it
        if (!tx.operationReferenceId) {
          logger.info('Retrying checkout — no operationReferenceId', { referenceId: tx.referenceId });
          let parsed = tx.requestPayload;
          try { parsed = JSON.parse(parsed); } catch (_) { parsed = {}; }
          await initiateMoneyCollection({
            provider: tx.provider,
            customerAccountNumber: tx.customerAccountNumber,
            customerName:          tx.customerName,
            amount:                tx.amount,
            currencyCode:          tx.currencyCode || 'RWF',
            referenceId:           tx.referenceId,
            agentId:               tx.agentId,
            callbackUrl:           tx.callbackUrl,
            additionalProperties:  parsed.additionalProperties || {},
          });
          continue;
        }

        // ── PATH 1: provider push callback ─────────────────────────────────────
        const notification = await getNotificationFromPushCallback(tx.referenceId);
        if (notification) {
          const newStatus = mapStatus(notification.status);
          if (!newStatus) {
            logger.info('Push callback arrived but status still pending', { referenceId: tx.referenceId, status: notification.status });
            continue;
          }
          logger.info('PATH 1 — resolving from push callback', { referenceId: tx.referenceId, newStatus });
          const message = notification.message || (newStatus === 'success' ? 'Transaction completed' : 'Transaction failed');
          await processResolvedTransaction(tx, newStatus, message, notification, 'push_callback');
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }

        // ── PATH 2: provider status API fallback ───────────────────────────────
        const azampayResult = await queryAzampayStatusAPI(tx);
        if (!azampayResult) continue;

        logger.info('PATH 2 — resolving from provider status API', { referenceId: tx.referenceId, newStatus: azampayResult.newStatus });
        await processResolvedTransaction(tx, azampayResult.newStatus, azampayResult.message, azampayResult.raw, 'azampay_api');
        await new Promise((r) => setTimeout(r, 300));

      } catch (err) {
        logger.error('Error processing pending transaction', { referenceId: tx.referenceId, error: err.message });
      }
    }
  } catch (error) {
    logger.error('Error in processPendingTransactions', { error: error.message });
  }
};

export const startTransactionStatusChecker = () => {
  setTimeout(async () => {
    logger.info('Running initial transaction status check');
    await processPendingTransactions();
  }, 10_000);

  setInterval(async () => {
    if (checkerRunning) {
      logger.info('Fallback checker: previous run still in progress — skipping tick');
      return;
    }
    checkerRunning = true;
    try {
      await processPendingTransactions();
    } catch (err) {
      logger.error('Unhandled error in fallback checker', { error: err.message });
    } finally {
      checkerRunning = false;
    }
  }, FALLBACK_INTERVAL_MS);

  logger.info(`Transaction status checker started — interval: ${FALLBACK_INTERVAL_MS / 1000}s`);
};

// ─── Manual / on-demand check (SSE on-connect probe + API endpoint) ───────────

/**
 * Checks a single transaction immediately.
 * Tries PATH 1 (push callback) then PATH 2 (provider API) in order.
 */
export const checkSpecificTransaction = async (referenceId) => {
  try {
    const [tx] = await sequelize.query(
      'SELECT * FROM new_money_collection WHERE referenceId = ? LIMIT 1',
      { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
    );

    if (!tx) return { success: false, message: 'Transaction not found' };

    if (tx.status !== 'pending') {
      return {
        success: true,
        message: 'Transaction already resolved',
        data: { referenceId, status: tx.status },
      };
    }

    // ── PATH 1: provider push callback ─────────────────────────────────────────
    const notification = await getNotificationFromPushCallback(referenceId);
    if (notification) {
      const newStatus = mapStatus(notification.status);
      if (newStatus) {
        logger.info('checkSpecificTransaction PATH 1 — push callback', { referenceId, newStatus });
        const message = notification.message || (newStatus === 'success' ? 'Transaction completed' : 'Transaction failed');
        await processResolvedTransaction(tx, newStatus, message, notification, 'push_callback');
      }
      return {
        success: true,
        message: 'Status resolved from provider push callback',
        data: { referenceId, status: newStatus || 'pending', source: 'push_callback' },
      };
    }

    // ── PATH 2: provider status API fallback ───────────────────────────────────
    if (!tx.operationReferenceId) {
      return {
        success: true,
        message: 'Waiting for provider to acknowledge the transaction',
        data: { referenceId, status: 'pending', source: 'no_operation_reference' },
      };
    }

    const azampayResult = await queryAzampayStatusAPI(tx);
    if (azampayResult) {
      logger.info('checkSpecificTransaction PATH 2 — provider status API', { referenceId, newStatus: azampayResult.newStatus });
      await processResolvedTransaction(tx, azampayResult.newStatus, azampayResult.message, azampayResult.raw, 'azampay_api');
      return {
        success: true,
        message: 'Status resolved from provider status API',
        data: { referenceId, status: azampayResult.newStatus, source: 'azampay_api' },
      };
    }

    return {
      success: true,
      message: 'Waiting for provider push callback or status API response',
      data: { referenceId, status: 'pending', source: 'awaiting' },
    };

  } catch (error) {
    logger.error('Error in checkSpecificTransaction', { referenceId, error: error.message });
    return { success: false, message: 'Error checking transaction status', error: error.message };
  }
};
