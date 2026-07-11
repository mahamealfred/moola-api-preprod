import logger from '../utils/logger.js';
import { getLogs } from '../utils/transactionLog.js';
import { addSSEClient, removeSSEClient } from '../utils/sseConnections.js';
import {
  initiateDisbursement,
  getDisbursementById,
  getAgentDisbursements,
  getAllDisbursements,
  updateDisbursementStatus,
} from '../services/disbursementService.js';
import { checkBalance, nameLookup } from '../services/azampayDisbursementService.js';

export const initiateDisbursementHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const { bankAccountId, amount, description, transferTypeId, callbackUrl } = req.body;

    if (!bankAccountId || !amount) {
      return res.status(400).json({ success: false, message: 'bankAccountId and amount are required' });
    }
    const amountVal = parseFloat(amount);
    if (isNaN(amountVal) || amountVal < 500) {
      return res.status(400).json({ success: false, message: 'Minimum disbursement amount is 500 RWF' });
    }
    if (callbackUrl) {
      try { new URL(callbackUrl); } catch (_) {
        return res.status(400).json({ success: false, message: 'callbackUrl must be a valid URL' });
      }
    }

    const result = await initiateDisbursement({ agentId, bankAccountId, amount: amountVal, description, transferTypeId, callbackUrl });

    if (!result.success) {
      return res.status(422).json(result);
    }
    return res.status(202).json(result);
  } catch (error) {
    logger.error('Error in initiateDisbursementHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error', error: error.message });
  }
};

export const getDisbursementHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const tx = await getDisbursementById(id);
    if (!tx) return res.status(404).json({ success: false, message: 'Disbursement not found' });
    return res.status(200).json({ success: true, data: tx });
  } catch (error) {
    logger.error('Error in getDisbursementHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getAgentDisbursementsHandler = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;
    const { status, startDate, endDate, limit = 50, offset = 0 } = req.query;
    const filters = {};
    if (status)    filters.status    = status;
    if (startDate) filters.startDate = startDate;
    if (endDate)   filters.endDate   = endDate;

    const data = await getAgentDisbursements(agentId, filters, parseInt(limit), parseInt(offset));
    return res.status(200).json({ success: true, count: data.length, data, pagination: { limit: parseInt(limit), offset: parseInt(offset) } });
  } catch (error) {
    logger.error('Error in getAgentDisbursementsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getAllDisbursementsHandler = async (req, res) => {
  try {
    const { agentId, status, startDate, endDate, limit = 100, offset = 0 } = req.query;
    const filters = {};
    if (agentId)   filters.agentId   = agentId;
    if (status)    filters.status    = status;
    if (startDate) filters.startDate = startDate;
    if (endDate)   filters.endDate   = endDate;

    const data = await getAllDisbursements(filters, parseInt(limit), parseInt(offset));
    return res.status(200).json({ success: true, count: data.length, data, filters, pagination: { limit: parseInt(limit), offset: parseInt(offset) } });
  } catch (error) {
    logger.error('Error in getAllDisbursementsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getDisbursementLogsHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const logs = await getLogs(id);
    return res.status(200).json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    logger.error('Error in getDisbursementLogsHandler', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const checkAzampayBalanceHandler = async (req, res) => {
  try {
    const result = await checkBalance();
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error fetching disbursement balance', { error: error.message });
    return res.status(503).json({ success: false, message: 'Disbursement balance is temporarily unavailable. Please try again later.' });
  }
};

export const nameLookupHandler = async (req, res) => {
  try {
    const { accountNumber } = req.body;
    if (!accountNumber) {
      return res.status(400).json({ success: false, message: 'accountNumber is required' });
    }
    const result = await nameLookup(accountNumber);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error in nameLookupHandler', { error: error.message });
    return res.status(422).json({ success: false, message: 'Recipient could not be verified. Please check the account number and try again.' });
  }
};

/**
 * SSE stream for real-time disbursement status updates.
 */
export const statusStreamHandler = async (req, res) => {
  const { id } = req.params;

  res.set({
    'Content-Type':      'text/event-stream',
    'Cache-Control':     'no-cache',
    'X-Accel-Buffering': 'no',
    Connection:          'keep-alive',
  });
  res.flushHeaders();

  const send = (data) => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (_) {}
  };

  // Send current status immediately
  try {
    const tx = await getDisbursementById(id);
    if (!tx) {
      send({ error: 'Disbursement not found', referenceId: id });
      return res.end();
    }
    send({ type: 'status', referenceId: id, status: tx.status, updatedAt: tx.updatedAt });
    if (tx.status !== 'PROCESSING' && tx.status !== 'PENDING') return res.end();
  } catch (err) {
    send({ error: 'Failed to fetch status', referenceId: id });
    return res.end();
  }

  addSSEClient(id, res);

  const heartbeat = setInterval(() => {
    try { res.write(': heartbeat\n\n'); } catch (_) { cleanup(); }
  }, 20_000);

  const timeout = setTimeout(() => {
    send({ referenceId: id, status: 'timeout', message: 'Check your disbursements list for the final status.' });
    cleanup();
  }, 600_000);

  const cleanup = () => {
    clearInterval(heartbeat);
    clearTimeout(timeout);
    removeSSEClient(id, res);
    try { res.end(); } catch (_) {}
  };

  req.on('close', cleanup);
  req.on('error', cleanup);
};
