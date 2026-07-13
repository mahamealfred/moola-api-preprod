import sequelize from '../db/config.js';
import logger from '../utils/logger.js';
import { addLog, STAGE } from '../utils/transactionLog.js';
import { getTransactionStatus } from '../services/azampayDisbursementService.js';
import { processResolvedDisbursement } from '../services/disbursementService.js';

// Exponential-backoff circuit breaker
const circuit = {
  failures:   0,
  openUntil:  null,
  THRESHOLD:  3,
  BASE_MS:    30_000,
  MAX_MS:     300_000,
};

const recordFailure = () => {
  circuit.failures += 1;
  if (circuit.failures >= circuit.THRESHOLD) {
    const tier    = Math.floor((circuit.failures - circuit.THRESHOLD) / 3);
    const backoff = Math.min(circuit.BASE_MS * Math.pow(2, tier), circuit.MAX_MS);
    circuit.openUntil = Date.now() + backoff;
    logger.warn(`Disbursement status circuit OPEN for ${backoff / 1000}s (failures: ${circuit.failures})`);
  }
};

const recordSuccess = () => {
  circuit.failures  = 0;
  circuit.openUntil = null;
};

export const resetCircuitBreaker = () => {
  circuit.failures  = 0;
  circuit.openUntil = null;
  logger.info('Disbursement circuit breaker reset');
};

let checkerInterval = null;

export const startDisbursementStatusChecker = () => {
  if (checkerInterval) return;
  checkerInterval = setInterval(checkPendingDisbursements, 30_000);
  logger.info('Disbursement status checker started (every 30s)');
};

const checkPendingDisbursements = async () => {
  if (circuit.openUntil && Date.now() < circuit.openUntil) {
    logger.debug(`Disbursement circuit OPEN — skipping check (reopens in ${Math.ceil((circuit.openUntil - Date.now()) / 1000)}s)`);
    return;
  }

  let pending;
  try {
    pending = await sequelize.query(
      `SELECT id, externalReferenceId, pgReferenceId, status, agentId, retryCount
       FROM disbursement_transactions
       WHERE status IN ('PROCESSING', 'PENDING')
         AND pgReferenceId IS NOT NULL
         AND retryCount < maxRetries
       ORDER BY createdAt ASC
       LIMIT 20`,
      { type: sequelize.QueryTypes.SELECT }
    );
  } catch (err) {
    logger.error('Disbursement status checker DB query failed', { error: err.message });
    return;
  }

  if (!pending.length) return;
  logger.info(`Disbursement status checker: checking ${pending.length} pending`);

  for (const disb of pending) {
    await queryStatus(disb);
  }
};

/** Read the most recent provider push-callback row from disbursement_callbacks (PATH 1). */
const getNotificationFromPushCallback = async (externalReferenceId) => {
  const [row] = await sequelize.query(
    `SELECT transactionstatus, message, reference, transactionid
     FROM disbursement_callbacks
     WHERE utilityref = ?
     ORDER BY receivedAt DESC
     LIMIT 1`,
    { replacements: [externalReferenceId], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

/** Normalise any provider status string → 'success' | 'failure' | null */
const mapCallbackStatus = (raw = '') => {
  const s = raw.toLowerCase();
  if (s === 'success' || s === 'successful') return 'success';
  if (s === 'failure' || s === 'failed' || s === 'cancelled') return 'failure';
  return null;
};

const queryStatus = async (disb) => {
  // ── PATH 1: provider may have already pushed a callback we haven't resolved yet ──
  // (e.g. the push callback arrived but the utilityref lookup failed at the time,
  // or the service restarted between callback receipt and resolution.)
  try {
    const notification = await getNotificationFromPushCallback(disb.externalReferenceId);
    if (notification) {
      const newStatus = mapCallbackStatus(notification.transactionstatus);
      if (newStatus) {
        logger.info('PATH 1 — resolving from stored push callback', { id: disb.id, newStatus });
        const tx = await sequelize.query(
          'SELECT * FROM disbursement_transactions WHERE id = ? LIMIT 1',
          { replacements: [disb.id], type: sequelize.QueryTypes.SELECT }
        ).then(r => r[0]);
        if (tx) {
          await processResolvedDisbursement(tx, newStatus, notification.message || '', {
            reference:         notification.reference,
            pgReferenceId:     disb.pgReferenceId,
            transactionstatus: notification.transactionstatus,
          });
        }
        return;
      }
    }
  } catch (err) {
    logger.warn('Disbursement PATH 1 push-callback lookup failed', { id: disb.id, error: err.message });
  }

  // ── PATH 2: no push callback yet — poll the provider's status API directly ──────
  try {
    const result = await getTransactionStatus({ pgReferenceId: disb.pgReferenceId });
    recordSuccess();

    addLog(disb.id, STAGE.STATUS_API_CHECKED,
      `Status API: ${result.status}`,
      { pgReferenceId: disb.pgReferenceId, fspReferenceId: result.fspReferenceId }
    );

    if (result.status === 'success' || result.status === 'failure') {
      const tx = await sequelize.query(
        'SELECT * FROM disbursement_transactions WHERE id = ? LIMIT 1',
        { replacements: [disb.id], type: sequelize.QueryTypes.SELECT }
      ).then(r => r[0]);
      if (tx) {
        await processResolvedDisbursement(tx, result.status, result.message || '', {
          reference:        result.fspReferenceId,
          pgReferenceId:    result.pgReferenceId,
          transactionstatus: result.status,
        });
      }
    } else {
      addLog(disb.id, STAGE.STATUS_API_PENDING, `Settlement still pending`);
      await sequelize.query(
        'UPDATE disbursement_transactions SET retryCount = retryCount + 1, updatedAt = NOW() WHERE id = ?',
        { replacements: [disb.id], type: sequelize.QueryTypes.UPDATE }
      );
    }
  } catch (err) {
    recordFailure();
    addLog(disb.id, STAGE.STATUS_API_FAILED, `Status check failed`);
    logger.warn('Disbursement status API error', { id: disb.id, error: err.message });
  }
};

export const checkSpecificDisbursement = async (id) => {
  const [disb] = await sequelize.query(
    'SELECT * FROM disbursement_transactions WHERE id = ? LIMIT 1',
    { replacements: [id], type: sequelize.QueryTypes.SELECT }
  );
  if (!disb) return { success: false, message: 'Disbursement not found' };
  if (!disb.pgReferenceId) return { success: false, message: 'Disbursement not yet submitted to payment network' };

  await queryStatus(disb);
  return { success: true, message: 'Status check triggered' };
};
