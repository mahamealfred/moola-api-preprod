import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { addLog, STAGE } from '../utils/transactionLog.js';
import { getDisbursementByExternalRef, processResolvedDisbursement } from '../services/disbursementService.js';

/**
 * POST /api/notification/callback
 * Inbound settlement notification from the payment provider.
 *
 * The provider authenticates with: Authorization: Bearer <AZAMPAY_DISB_CALLBACK_SECRET>
 * We respond 200 immediately, then process asynchronously.
 *
 * Payload fields:
 *   transactionid      — provider's pgReferenceId
 *   utilityref         — Our externalReferenceId
 *   transactionstatus  — "success" | "failure"
 *   amount, msisdn, operator, reference, message
 */
export const receiveDisbursementCallback = async (req, res) => {
  res.status(200).send('OK');
  processCallbackAsync(req.body).catch(err =>
    logger.error('Error in disbursement callback processing', { error: err.message })
  );
};

const processCallbackAsync = async (payload) => {
  const {
    transactionid,
    utilityref,
    transactionstatus,
    amount,
    msisdn,
    operator,
    reference,
    message,
  } = payload;

  logger.info('Disbursement settlement callback received', { transactionid, utilityref, transactionstatus });

  addLog(utilityref || transactionid, STAGE.CALLBACK_RECEIVED,
    `Settlement notification received — status: ${transactionstatus} (${operator || ''})`,
    { transactionid, transactionstatus, reference }
  );

  // Store raw callback (idempotent on transactionid)
  try {
    await sequelize.query(
      `INSERT INTO disbursement_callbacks
         (transactionid, utilityref, transactionstatus, amount, msisdn, operator, reference, message, rawPayload, receivedAt, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         transactionstatus = VALUES(transactionstatus),
         message           = VALUES(message)`,
      {
        replacements: [
          transactionid || null, utilityref || null, transactionstatus || null,
          amount || null, msisdn || null, operator || null, reference || null,
          message || null, JSON.stringify(payload),
        ],
        type: sequelize.QueryTypes.INSERT,
      }
    );
  } catch (err) {
    logger.warn('Failed to store disbursement callback', { transactionid, error: err.message });
  }

  const disb = utilityref ? await getDisbursementByExternalRef(utilityref) : null;
  if (!disb) {
    logger.warn('Disbursement callback for unknown externalReferenceId', { utilityref, transactionid });
    return;
  }

  const rawStatus = (transactionstatus || '').toLowerCase();
  let newStatus = null;
  if (rawStatus === 'success' || rawStatus === 'successful') newStatus = 'success';
  else if (rawStatus === 'failure' || rawStatus === 'failed' || rawStatus === 'cancelled') newStatus = 'failure';

  if (!newStatus) {
    logger.info('Disbursement callback still pending', { utilityref, rawStatus });
    return;
  }

  await processResolvedDisbursement(disb, newStatus, message || '', { ...payload, pgReferenceId: transactionid });
};
