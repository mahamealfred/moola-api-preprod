import sequelize from '../db/config.js';
import { notifySSEClients } from './sseConnections.js';
import logger from './logger.js';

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
  RESOLVED_SUCCESS:   'RESOLVED_SUCCESS',
  RESOLVED_FAILED:    'RESOLVED_FAILED',
};

export const addLog = (referenceId, stage, message, metadata = null) => {
  const createdAt = new Date().toISOString();

  // Fire-and-forget DB insert
  sequelize.query(
    `INSERT INTO disbursement_audit_logs (referenceId, stage, actionType, message, metadata, createdAt)
     VALUES (?, ?, ?, ?, ?, NOW())`,
    {
      replacements: [
        referenceId, stage, stage, message,
        metadata ? JSON.stringify(metadata) : null,
      ],
      type: sequelize.QueryTypes.INSERT,
    }
  ).catch(err => logger.warn('addLog DB insert failed', { referenceId, stage, error: err.message }));

  // Push to any open SSE streams for this transaction
  notifySSEClients(referenceId, { type: 'log', referenceId, stage, message, metadata, createdAt });
};

export const getLogs = async (referenceId) => {
  const rows = await sequelize.query(
    `SELECT id, stage, actionType, message, metadata, createdAt
     FROM disbursement_audit_logs
     WHERE referenceId = ?
     ORDER BY createdAt ASC`,
    { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
  );
  return rows.map(r => ({
    ...r,
    metadata: r.metadata ? (() => { try { return JSON.parse(r.metadata); } catch { return r.metadata; } })() : null,
  }));
};
