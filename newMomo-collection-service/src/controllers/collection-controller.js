import logger from '../utils/logger.js';
import {
  initiateMoneyCollection,
  getCollectionByReferenceId,
  getAllCollections,
  updateCollectionStatus,
} from '../services/collectionService.js';
import { checkSpecificTransaction, processResolvedTransaction } from '../jobs/transactionStatusChecker.js';
import { addSSEClient, removeSSEClient } from '../utils/sseConnections.js';
import { getLogs } from '../utils/transactionLog.js';

export const initiateCollection = async (req, res) => {
  
  try {
    const {
      provider, customerAccountNumber, customerName,
      currencyCode = 'RWF', amount, referenceId,
      callbackUrl, additionalProperties,
    } = req.body;

    const agentId = req.user?.agentId || req.user?.id;

    if (!provider || !customerAccountNumber || !customerName || !amount || !referenceId) {
      return res.status(400).json({
        success: false,
        message: 'Required fields: provider, customerAccountNumber, customerName, amount, referenceId',
      });
    }

    const amountValue = parseFloat(amount);
    if (isNaN(amountValue) || amountValue <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be a positive number' });
    }

    const existing = await getCollectionByReferenceId(referenceId);
    if (existing) {
      return res.status(400).json({ success: false, message: 'referenceId already exists' });
    }

    logger.info('Processing collection request', { referenceId, provider, agentId });

    const result = await initiateMoneyCollection({
      provider, customerAccountNumber, customerName, currencyCode,
      amount: amountValue, referenceId, agentId,
      callbackUrl: callbackUrl || null,
      additionalProperties: additionalProperties || {},
    });

    if (result.success) {
      return res.status(202).json({ success: true, message: result.message, data: result.data });
    }

    // Use 422 for provider rejections so the frontend can read `message` from the body
    return res.status(422).json({ success: false, message: result.message, error: result.error });
  } catch (error) {
    logger.error('Error in initiateCollection', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const getCollectionByReference = async (req, res) => {
  try {
    const { referenceId } = req.params;
    const transaction = await getCollectionByReferenceId(referenceId);
    if (!transaction) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    return res.status(200).json({ success: true, data: transaction });
  } catch (error) {
    logger.error('Error in getCollectionByReference', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const getAgentCollections = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    if (!agentId) {
      return res.status(401).json({ success: false, message: 'Agent ID not found in token' });
    }

    const { status, provider, startDate, endDate, limit = 100, offset = 0 } = req.query;
    const filters = { agentId };
    if (status) filters.status = status;
    if (provider) filters.provider = provider;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    const transactions = await getAllCollections(filters, parseInt(limit), parseInt(offset));
    return res.status(200).json({
      success: true,
      count: transactions.length,
      data: transactions,
      pagination: { limit: parseInt(limit), offset: parseInt(offset) },
    });
  } catch (error) {
    logger.error('Error in getAgentCollections', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const getAllCollectionsHandler = async (req, res) => {
  try {
    const { status, provider, agentId, startDate, endDate, limit = 100, offset = 0 } = req.query;
    const filters = {};
    if (status) filters.status = status;
    if (provider) filters.provider = provider;
    if (agentId) filters.agentId = agentId;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    const transactions = await getAllCollections(filters, parseInt(limit), parseInt(offset));
    return res.status(200).json({
      success: true,
      count: transactions.length,
      data: transactions,
      filters,
      pagination: { limit: parseInt(limit), offset: parseInt(offset) },
    });
  } catch (error) {
    logger.error('Error in getAllCollections', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const updateCollectionStatusHandler = async (req, res) => {
  try {
    const { referenceId } = req.params;
    const { status, message } = req.body;

    if (!referenceId || !status) {
      return res.status(400).json({ success: false, message: 'referenceId and status are required' });
    }

    // Resolving to success/failed must go through the same pipeline as the
    // push-callback and polling paths, otherwise the client's callbackUrl
    // (e.g. xyzApp), the subscriber broadcast, and the agent float credit
    // are silently skipped.
    if (status === 'success' || status === 'failed') {
      const tx = await getCollectionByReferenceId(referenceId);
      if (!tx) {
        return res.status(404).json({ success: false, message: 'Transaction not found' });
      }
      if (tx.status !== 'pending') {
        return res.status(200).json({ success: true, message: 'Transaction already resolved', data: { referenceId, status: tx.status } });
      }
      await processResolvedTransaction(tx, status, message || '', null, 'manual');
      return res.status(200).json({ success: true, message: 'Status updated and client notified' });
    }

    await updateCollectionStatus(referenceId, status, message);
    return res.status(200).json({ success: true, message: 'Status updated successfully' });
  } catch (error) {
    logger.error('Error in updateCollectionStatus', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const getTransactionLogsHandler = async (req, res) => {
  try {
    const { referenceId } = req.params;
    if (!referenceId) {
      return res.status(400).json({ success: false, message: 'referenceId is required' });
    }
    const logs = await getLogs(referenceId);
    return res.status(200).json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    logger.error('Error fetching transaction logs', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const checkTransactionStatusHandler = async (req, res) => {
  try {
    const { referenceId } = req.params;
    if (!referenceId) {
      return res.status(400).json({ success: false, message: 'referenceId is required' });
    }
    const result = await checkSpecificTransaction(referenceId);
    return res.status(result.success ? 200 : 404).json(result);
  } catch (error) {
    logger.error('Error in checkTransactionStatus', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

/**
 * GET /api/collection/:referenceId/status-stream
 * Server-Sent Events stream — pushes status updates to the frontend the moment
 * the provider's push callback arrives (or when the fallback checker resolves).
 *
 * The client also receives the current status immediately on connect,
 * and a heartbeat every 20s to keep the connection alive through proxies.
 *
 * Auth: token passed as ?token= query param (EventSource doesn't support headers).
 * The gateway/middleware validates it; this handler just sets up SSE.
 */
export const statusStreamHandler = async (req, res) => {
  const { referenceId } = req.params;

  res.set({
    'Content-Type':    'text/event-stream',
    'Cache-Control':   'no-cache',
    'X-Accel-Buffering': 'no',
    Connection:        'keep-alive',
  });
  res.flushHeaders();

  const send = (data) => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (_) {}
  };

  // 1. Send current DB status immediately so the frontend has something to show
  try {
    const tx = await getCollectionByReferenceId(referenceId);
    if (!tx) {
      send({ error: 'Transaction not found', referenceId });
      return res.end();
    }
    send({ type: 'status', referenceId, status: tx.status, message: tx.message, updatedAt: tx.updatedAt });
    if (tx.status !== 'pending') return res.end();
  } catch (err) {
    logger.error('SSE: error fetching initial status', { referenceId, error: err.message });
    send({ error: 'Failed to fetch status', referenceId });
    return res.end();
  }

  // 2. Register so notifySSEClients() can push to this connection
  addSSEClient(referenceId, res);

  let probeRunning = false;

  // Shared probe: checks push callback first, then provider status API.
  // If the transaction resolves, processResolvedTransaction fires notifySSEClients
  // which pushes the update to this SSE connection automatically.
  const probe = () => {
    if (probeRunning) return;
    probeRunning = true;
    checkSpecificTransaction(referenceId)
      .catch(err => logger.error('SSE probe failed', { referenceId, error: err.message }))
      .finally(() => { probeRunning = false; });
  };

  // 3. Probe immediately on connect (catches resolved transactions right away)
  probe();

  // 4. Re-probe every 30s while still pending — handles:
  //    - circuit breaker recovering after a cooldown period
  //    - push callback arriving late and being picked up from collection_notification
  //    - provider status API becoming available after a timeout window
  const pollInterval = setInterval(probe, 30_000);

  // 5. Heartbeat every 20s (keeps connection alive through proxies / load balancers)
  const heartbeat = setInterval(() => {
    try { res.write(': heartbeat\n\n'); } catch (_) { cleanup(); }
  }, 20_000);

  // 6. Hard timeout at 10 minutes — do one final probe before closing
  //    so we don't show "still processing" if the payment actually completed
  const timeout = setTimeout(async () => {
    await checkSpecificTransaction(referenceId).catch(() => {});

    // Re-read DB — if the final probe resolved it, the SSE event was already sent
    // by notifySSEClients inside processResolvedTransaction
    try {
      const tx = await getCollectionByReferenceId(referenceId);
      if (tx && tx.status !== 'pending') {
        // Already notified via notifySSEClients — just close cleanly
        cleanup();
        return;
      }
    } catch (_) {}

    // Genuinely still pending after 10 minutes
    send({
      referenceId,
      status:  'timeout',
      message: 'Payment is taking longer than expected. Your transaction is still being processed — check the transactions list for the final status.',
    });
    cleanup();
  }, 600_000); // 10 minutes

  const cleanup = () => {
    clearInterval(pollInterval);
    clearInterval(heartbeat);
    clearTimeout(timeout);
    removeSSEClient(referenceId, res);
    try { res.end(); } catch (_) {}
  };

  req.on('close', cleanup);
  req.on('error', cleanup);
};
