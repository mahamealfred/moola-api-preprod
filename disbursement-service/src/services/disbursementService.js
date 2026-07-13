import { v4 as uuidv4 } from 'uuid';
import sequelize from '../db/config.js';
import logger from '../utils/logger.js';
import { addLog, STAGE } from '../utils/transactionLog.js';
import { notifySSEClients } from '../utils/sseConnections.js';
import { nameLookup, checkBalance, disburse, getTransactionStatus } from './azampayDisbursementService.js';
import { getAccountById, getSettings, addToDailyWithdrawn, resetDailyLimit } from './bankAccountService.js';
import { debitAgentAccount } from './corePaymentService.js';
import { sendWebhook, broadcastToSubscribers } from './webhookService.js';

// ── Helpers ───────────────────────────────────────────────────────────────

const genExternalRef = () => {
  // ≤30 chars, alphanumeric + hyphens only
  return `DSB-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
};

const storeDisbursement = async (data) => {
  const {
    id, agentId, bankAccountId = null, bankName, accountNumber, accountHolderName,
    amount, currency = 'RWF', status = 'PENDING', externalReferenceId,
    pgReferenceId = null, description = null, processingFee = 0, platformFee = 100,
    requestPayload = null, responsePayload = null, metadata = null,
    coreDebitTransactionId = null, coreDebitStatus = null, callbackUrl = null,
  } = data;

  await sequelize.query(
    `INSERT INTO disbursement_transactions
       (id, agentId, bankAccountId, bankName, accountNumber, accountHolderName,
        amount, currency, status, externalReferenceId, pgReferenceId,
        description, processingFee, platformFee,
        requestPayload, responsePayload, metadata,
        coreDebitTransactionId, coreDebitStatus, callbackUrl,
        transactionDate, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW(), NOW())
     ON DUPLICATE KEY UPDATE
       pgReferenceId = COALESCE(VALUES(pgReferenceId), pgReferenceId),
       status = VALUES(status),
       responsePayload = VALUES(responsePayload),
       coreDebitTransactionId = COALESCE(VALUES(coreDebitTransactionId), coreDebitTransactionId),
       coreDebitStatus = COALESCE(VALUES(coreDebitStatus), coreDebitStatus),
       updatedAt = NOW()`,
    {
      replacements: [
        id, agentId, bankAccountId, bankName, accountNumber, accountHolderName,
        amount, currency, status, externalReferenceId, pgReferenceId,
        description, processingFee, platformFee,
        requestPayload ? JSON.stringify(requestPayload) : null,
        responsePayload ? JSON.stringify(responsePayload) : null,
        metadata ? JSON.stringify(metadata) : null,
        coreDebitTransactionId, coreDebitStatus, callbackUrl,
      ],
      type: sequelize.QueryTypes.INSERT,
    }
  );
};

export const updateDisbursementStatus = async (id, status, { pgReferenceId, fspReferenceId, failureReason, callbackPayload } = {}) => {
  const sets = ['status = ?', 'updatedAt = NOW()'];
  const vals = [status];

  if (pgReferenceId)   { sets.push('pgReferenceId = ?');   vals.push(pgReferenceId); }
  if (fspReferenceId)  { sets.push('fspReferenceId = ?');  vals.push(fspReferenceId); }
  if (failureReason)   { sets.push('failureReason = ?');   vals.push(failureReason); }
  if (callbackPayload) { sets.push('callbackPayload = ?'); vals.push(JSON.stringify(callbackPayload)); }
  if (status === 'COMPLETED' || status === 'FAILED') {
    sets.push('completionDate = NOW()');
  }
  vals.push(id);

  await sequelize.query(
    `UPDATE disbursement_transactions SET ${sets.join(', ')} WHERE id = ?`,
    { replacements: vals, type: sequelize.QueryTypes.UPDATE }
  );
};

// ── Main initiation ───────────────────────────────────────────────────────

/**
 * Full disbursement flow:
 *  1. Validate agent settings (min/max, daily limit)
 *  2. NameLookup to confirm recipient
 *  3. CheckBalance — ensure provider balance covers amount + fee
 *  4. Debit agent account via Cyclos
 *  5. Send payout via provider /disburse
 *  6. Persist record, log every step
 */
export const initiateDisbursement = async ({
  agentId, bankAccountId, amount, description, transferTypeId, callbackUrl = null,
}) => {
  const disbId = uuidv4();
  const externalReferenceId = genExternalRef();

  addLog(disbId, STAGE.INITIATED, `Disbursement initiated — ${amount} RWF`, { agentId, bankAccountId });

  // 1. Load bank account
  const account = await getAccountById(bankAccountId, agentId);
  if (!account) {
    addLog(disbId, STAGE.CHECKOUT_FAILED, 'Bank account not found');
    return { success: false, message: 'Bank account not found or does not belong to this agent' };
  }
  if (!account.isVerified) {
    addLog(disbId, STAGE.CHECKOUT_FAILED, 'Bank account not verified');
    return { success: false, message: 'Bank account must be verified before disbursement. Please verify it first.' };
  }

  // 2. Load + validate settings
  const settings = await getSettings(agentId);

  // Reset daily limit if it's a new day
  const today = new Date().toISOString().slice(0, 10);
  if (settings.dailyResetDate !== today) {
    await resetDailyLimit(agentId);
    settings.dailyWithdrawnAmount = 0;
  }

  if (amount < settings.minimumWithdrawalAmount) {
    return { success: false, message: `Minimum disbursement is ${settings.minimumWithdrawalAmount} RWF` };
  }
  if (amount > settings.maximumDailyWithdrawal) {
    return { success: false, message: `Amount exceeds maximum single disbursement of ${settings.maximumDailyWithdrawal} RWF` };
  }
  const remainingDaily = settings.maximumDailyWithdrawal - (settings.dailyWithdrawnAmount || 0);
  if (amount > remainingDaily) {
    return { success: false, message: `Daily withdrawal limit reached. Remaining today: ${remainingDaily} RWF` };
  }

  // 3. NameLookup — confirm recipient
  let lookupResult;
  try {
    addLog(disbId, STAGE.CHECKOUT_SENT, `Verifying recipient: ${account.accountNumber} (${account.bankName})`);
    lookupResult = await nameLookup(account.accountNumber);
    addLog(disbId, STAGE.AUTH_FETCHED, `Recipient confirmed — ${lookupResult.accountName}`);
  } catch (err) {
    addLog(disbId, STAGE.CHECKOUT_FAILED, `Recipient verification failed: ${err.message}`);
    await storeDisbursement({
      id: disbId, agentId, bankAccountId,
      bankName: account.bankName, accountNumber: account.accountNumber,
      accountHolderName: account.accountHolderName,
      amount, externalReferenceId, status: 'FAILED',
      description, requestPayload: { bankAccountId, amount },
      metadata: { error: err.message, stage: 'namelookup' },
    });
    return { success: false, message: `Recipient verification failed: ${err.message}` };
  }

  // 4. Check disbursement wallet balance
  try {
    const { balance } = await checkBalance();
    const needed = amount + 100; // amount + platform fee
    addLog(disbId, STAGE.AUTH_FETCHED, `Disbursement balance: ${balance} RWF (need ${needed} RWF)`);
    if (balance < needed) {
      addLog(disbId, STAGE.CHECKOUT_FAILED, `Insufficient disbursement balance: ${balance} RWF < ${needed} RWF required`);
      await storeDisbursement({
        id: disbId, agentId, bankAccountId,
        bankName: account.bankName, accountNumber: account.accountNumber,
        accountHolderName: lookupResult.accountName,
        amount, externalReferenceId, status: 'FAILED',
        description, metadata: { error: 'Insufficient disbursement balance', balance, needed },
      });
      return { success: false, message: `Insufficient disbursement balance. Please contact support.` };
    }
  } catch (err) {
    logger.warn('Balance check failed — proceeding with disbursement', { disbId, error: err.message });
  }

  // 5. Debit agent account in Cyclos
  let coreDebitId = null;
  let coreDebitStatus = null;
  try {
    addLog(disbId, STAGE.CHECKOUT_SENT, `Debiting agent account in core system — ${amount} RWF`);
    const coreResult = await debitAgentAccount({
      toMemberId:     agentId,
      amount,
      transferTypeId: transferTypeId || settings.transferTypeId || 185,
      description:    description || `Disbursement to ${lookupResult.accountName}`,
    });
    coreDebitId     = coreResult.data?.id || null;
    coreDebitStatus = 'success';
    addLog(disbId, STAGE.FLOAT_CREDITED, `Agent account debited (core tx: ${coreDebitId})`);
  } catch (err) {
    addLog(disbId, STAGE.FLOAT_FAILED, `Core debit failed: ${err.message}`);
    await storeDisbursement({
      id: disbId, agentId, bankAccountId,
      bankName: account.bankName, accountNumber: account.accountNumber,
      accountHolderName: lookupResult.accountName,
      amount, externalReferenceId, status: 'FAILED',
      description, metadata: { error: err.message, stage: 'core_debit' },
    });
    return { success: false, message: `Failed to debit your account: ${err.message}` };
  }

  // 6. Persist the transaction in PROCESSING state before calling the provider
  await storeDisbursement({
    id: disbId, agentId, bankAccountId,
    bankName: account.bankName, accountNumber: account.accountNumber,
    accountHolderName: lookupResult.accountName,
    amount, currency: 'RWF', status: 'PROCESSING',
    externalReferenceId, description, platformFee: 100,
    requestPayload: { destination: { bankName: account.bankName, accountNumber: account.accountNumber, fullName: lookupResult.accountName }, amount, externalReferenceId },
    coreDebitTransactionId: coreDebitId, coreDebitStatus, callbackUrl,
    metadata: { lookupProvider: lookupResult.provider },
  });

  // 7. Send payout via payment network
  let pgReferenceId;
  try {
    addLog(disbId, STAGE.CHECKOUT_SENT, `Sending payout — ${account.bankName} ${account.accountNumber}`);
    const disbResult = await disburse({
      bankName:            lookupResult.provider || account.bankName,
      accountNumber:       account.accountNumber,
      fullName:            lookupResult.accountName,
      amount,
      externalReferenceId,
      remarks: description || `Disbursement — ${agentId}`,
    });
    pgReferenceId = disbResult.pgReferenceId;
    addLog(disbId, STAGE.CHECKOUT_SUCCESS, `Payout accepted — ref: ${pgReferenceId}`, { pgReferenceId, status: disbResult.status });
  } catch (err) {
    addLog(disbId, STAGE.CHECKOUT_FAILED, `Payout failed: ${err.message}`);
    await updateDisbursementStatus(disbId, 'FAILED', { failureReason: err.message });
    logger.error('Payout failed AFTER core debit', { disbId, coreDebitId, error: err.message });
    return {
      success: false,
      message: `Payout could not be completed. Your account has been debited — please contact support with reference ${disbId}.`,
      referenceId: disbId,
    };
  }

  // Update with pgReferenceId
  await updateDisbursementStatus(disbId, 'PROCESSING', { pgReferenceId });
  await addToDailyWithdrawn(agentId, amount);

  notifySSEClients(disbId, { type: 'status', referenceId: disbId, status: 'PROCESSING', pgReferenceId });

  return {
    success: true,
    message: 'Disbursement initiated — awaiting settlement from mobile network',
    data: {
      referenceId:         disbId,
      externalReferenceId,
      pgReferenceId,
      status:              'PROCESSING',
      amount,
      bankName:            account.bankName,
      accountNumber:       account.accountNumber,
      accountHolderName:   lookupResult.accountName,
    },
  };
};

// ── Queries ───────────────────────────────────────────────────────────────

export const getDisbursementById = async (id) => {
  const [row] = await sequelize.query(
    'SELECT * FROM disbursement_transactions WHERE id = ? LIMIT 1',
    { replacements: [id], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

export const getDisbursementByExternalRef = async (externalReferenceId) => {
  const [row] = await sequelize.query(
    'SELECT * FROM disbursement_transactions WHERE externalReferenceId = ? LIMIT 1',
    { replacements: [externalReferenceId], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

export const getAgentDisbursements = async (agentId, filters = {}, limit = 50, offset = 0) => {
  let q = `SELECT id, agentId, bankName, accountNumber, accountHolderName,
              amount, currency, status, externalReferenceId, pgReferenceId,
              fspReferenceId, processingFee, platformFee, description,
              failureReason, transactionDate, completionDate, createdAt, updatedAt
           FROM disbursement_transactions WHERE agentId = ?`;
  const reps = [agentId];
  if (filters.status)    { q += ' AND status = ?';     reps.push(filters.status); }
  if (filters.startDate) { q += ' AND createdAt >= ?'; reps.push(filters.startDate); }
  if (filters.endDate)   { q += ' AND createdAt <= ?'; reps.push(filters.endDate); }
  q += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
  reps.push(limit, offset);
  return sequelize.query(q, { replacements: reps, type: sequelize.QueryTypes.SELECT });
};

export const getAllDisbursements = async (filters = {}, limit = 100, offset = 0) => {
  let q = `SELECT id, agentId, bankName, accountNumber, accountHolderName,
              amount, currency, status, externalReferenceId, pgReferenceId,
              fspReferenceId, description, failureReason,
              transactionDate, completionDate, createdAt, updatedAt
           FROM disbursement_transactions WHERE 1=1`;
  const reps = [];
  if (filters.agentId)   { q += ' AND agentId = ?';   reps.push(filters.agentId); }
  if (filters.status)    { q += ' AND status = ?';     reps.push(filters.status); }
  if (filters.startDate) { q += ' AND createdAt >= ?'; reps.push(filters.startDate); }
  if (filters.endDate)   { q += ' AND createdAt <= ?'; reps.push(filters.endDate); }
  q += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
  reps.push(limit, offset);
  return sequelize.query(q, { replacements: reps, type: sequelize.QueryTypes.SELECT });
};

/**
 * Process a resolved disbursement (called from callback or status poller).
 *
 * Steps:
 *   1. Guard against double-processing (already COMPLETED/FAILED)
 *   2. Update transaction row in DB
 *   3. Notify client via per-transaction callbackUrl (sendWebhook)       — real-time
 *   4. Notify all registered webhook subscribers (broadcastToSubscribers) — real-time
 *   5. Push real-time update to open SSE connections (notifySSEClients)
 */
export const processResolvedDisbursement = async (disb, newStatus, message, callbackPayload) => {
  if (disb.status === 'COMPLETED' || disb.status === 'FAILED') {
    logger.info('Disbursement already resolved — skipping', { id: disb.id, status: disb.status });
    return;
  }

  const mappedStatus = newStatus === 'success' ? 'COMPLETED' : 'FAILED';
  addLog(disb.id, mappedStatus === 'COMPLETED' ? STAGE.RESOLVED_SUCCESS : STAGE.RESOLVED_FAILED,
    `Disbursement ${mappedStatus}: ${message || ''}`,
    { fspReferenceId: callbackPayload?.reference });

  await updateDisbursementStatus(disb.id, mappedStatus, {
    fspReferenceId: callbackPayload?.reference || null,
    failureReason:  mappedStatus === 'FAILED' ? message : null,
    callbackPayload,
  });

  const [updatedDisb] = await sequelize.query(
    'SELECT * FROM disbursement_transactions WHERE id = ? LIMIT 1',
    { replacements: [disb.id], type: sequelize.QueryTypes.SELECT }
  );
  const event = mappedStatus === 'COMPLETED' ? 'disbursement.completed' : 'disbursement.failed';
  const disbPayload = updatedDisb || disb;

  // ── Notify via per-transaction callbackUrl ──────────────────────────────
  if (disbPayload.callbackUrl) {
    logger.info('Sending webhook to per-transaction callbackUrl', {
      referenceId: disb.id,
      callbackUrl: disbPayload.callbackUrl,
      event,
    });
    await sendWebhook(disbPayload, event).catch(err =>
      logger.warn('Per-transaction webhook failed', { referenceId: disb.id, error: err.message })
    );
  }

  // ── Broadcast to all registered webhook subscribers ─────────────────────
  await broadcastToSubscribers(disbPayload, event).catch(err =>
    logger.warn('Subscriber broadcast failed', { referenceId: disb.id, error: err.message })
  );

  notifySSEClients(disb.id, {
    type:       'status',
    referenceId: disb.id,
    status:      mappedStatus,
    message:     message || '',
    fspReferenceId: callbackPayload?.reference || null,
  });

  logger.info(`Disbursement ${mappedStatus} and clients notified in real-time`, { id: disb.id, externalRef: disb.externalReferenceId });
};
