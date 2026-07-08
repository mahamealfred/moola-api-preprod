import sequelize from '../db/config.js';
import logger from './logger.js';
import { notifySSEClients } from './sseConnections.js';

/**
 * Stage constants — used consistently across the service.
 */
export const STAGE = {
  INITIATED:          'INITIATED',
  AUTH_FETCHED:       'AUTH_FETCHED',
  CHECKOUT_SENT:      'CHECKOUT_SENT',
  CHECKOUT_SUCCESS:   'CHECKOUT_SUCCESS',
  CHECKOUT_FAILED:    'CHECKOUT_FAILED',
  CALLBACK_RECEIVED:  'CALLBACK_RECEIVED',
  STATUS_API_CHECKED: 'STATUS_API_CHECKED',
  STATUS_API_PENDING: 'STATUS_API_PENDING',
  STATUS_API_FAILED:  'STATUS_API_FAILED',
  CIRCUIT_OPEN:       'CIRCUIT_OPEN',
  FLOAT_CREDITED:     'FLOAT_CREDITED',
  FLOAT_FAILED:       'FLOAT_FAILED',
  WEBHOOK_SENT:       'WEBHOOK_SENT',
  RESOLVED_SUCCESS:   'RESOLVED_SUCCESS',
  RESOLVED_FAILED:    'RESOLVED_FAILED',
};

/**
 * Write a stage log entry and push it to any open SSE connections.
 * Never throws — log failures are silent to avoid disrupting the main flow.
 */
export const addLog = async (referenceId, stage, message, metadata = null) => {
  const createdAt = new Date().toISOString();
  try {
    await sequelize.query(
      `INSERT INTO transaction_status_log (referenceId, stage, message, metadata, createdAt)
       VALUES (?, ?, ?, ?, NOW())`,
      {
        replacements: [
          referenceId,
          stage,
          message,
          metadata ? JSON.stringify(metadata) : null,
        ],
        type: sequelize.QueryTypes.INSERT,
      }
    );
  } catch (err) {
    logger.warn('Failed to write transaction log', { referenceId, stage, error: err.message });
  }

  // Push to any open SSE connections for this transaction
  notifySSEClients(referenceId, { type: 'log', referenceId, stage, message, metadata, createdAt });
};

/**
 * Fetch all stage log entries for a transaction, oldest first.
 */
export const getLogs = async (referenceId) => {
  try {
    const rows = await sequelize.query(
      `SELECT id, referenceId, stage, message, metadata, createdAt
       FROM transaction_status_log
       WHERE referenceId = ?
       ORDER BY createdAt ASC`,
      { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
    );
    return rows.map(r => ({
      ...r,
      metadata: r.metadata ? (() => { try { return JSON.parse(r.metadata); } catch { return null; } })() : null,
    }));
  } catch (err) {
    logger.warn('Failed to fetch transaction logs', { referenceId, error: err.message });
    return [];
  }
};
