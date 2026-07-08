import sequelize from '../db/config.js';
import logger from '../utils/logger.js';

export const createServiceFee = async ({ agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount }) => {
  if (!fee_type || fee_amount === undefined || fee_amount === null) {
    throw new Error('fee_type and fee_amount are required');
  }

  const [insertId] = await sequelize.query(
    `INSERT INTO service_fee (agentId, agentName, serviceName, serviceCode, cyclosTransferTypeId, fee_type, fee_amount)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    {
      replacements: [agentId ?? null, agentName ?? null, serviceName ?? null, serviceCode ?? null, cyclosTransferTypeId ?? null, fee_type, fee_amount],
      type: sequelize.QueryTypes.INSERT,
    }
  );

  return getServiceFeeById(insertId);
};

export const getAllServiceFees = async ({ agentId } = {}, limit = 100, offset = 0) => {
  let query = 'SELECT * FROM service_fee WHERE 1=1';
  const replacements = [];

  if (agentId) { query += ' AND agentId = ?'; replacements.push(agentId); }

  query += ' ORDER BY date DESC LIMIT ? OFFSET ?';
  replacements.push(parseInt(limit), parseInt(offset));

  return sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });
};

export const getServiceFeeById = async (id) => {
  const [row] = await sequelize.query(
    'SELECT * FROM service_fee WHERE ID = ? LIMIT 1',
    { replacements: [id], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

export const getServiceFeeByAgentId = async (agentId) => {
  const [row] = await sequelize.query(
    'SELECT * FROM service_fee WHERE agentId = ? ORDER BY date DESC LIMIT 1',
    { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
  );
  return row || null;
};

export const updateServiceFee = async (id, updates) => {
  const existing = await getServiceFeeById(id);
  if (!existing) return null;

  const allowed = ['agentName', 'serviceName', 'serviceCode', 'cyclosTransferTypeId', 'fee_type', 'fee_amount', 'agentId'];
  const fields = Object.keys(updates).filter((k) => allowed.includes(k));
  if (!fields.length) throw new Error('No valid fields to update');

  const setClause = fields.map((f) => `${f} = ?`).join(', ');
  const values = fields.map((f) => updates[f]);

  await sequelize.query(
    `UPDATE service_fee SET ${setClause} WHERE ID = ?`,
    { replacements: [...values, id], type: sequelize.QueryTypes.UPDATE }
  );

  return getServiceFeeById(id);
};

export const deleteServiceFee = async (id) => {
  const existing = await getServiceFeeById(id);
  if (!existing) return null;

  await sequelize.query(
    'DELETE FROM service_fee WHERE ID = ?',
    { replacements: [id], type: sequelize.QueryTypes.DELETE }
  );

  return existing;
};

/**
 * Resolve the net amount to credit after deducting the agent's configured fee.
 * Falls back to 1.5% if no service_fee record exists for the agent.
 */
export const resolveAgentFee = async (agentId, amount) => {
  try {
    const [row] = await sequelize.query(
      'SELECT fee_type, fee_amount, cyclosTransferTypeId FROM service_fee WHERE agentId = ? LIMIT 1',
      { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
    );

    if (!row) {
      const fee = amount * 0.015;
      return {
        fee: parseFloat(fee.toFixed(2)),
        netAmount: parseFloat((amount - fee).toFixed(2)),
        fee_type: 'PERCENTAGE',
        fee_amount: 1.5,
        cyclosTransferTypeId: null,
        source: 'default',
      };
    }

    const fee =
      row.fee_type === 'PERCENTAGE'
        ? amount * (parseFloat(row.fee_amount) / 100)
        : parseFloat(row.fee_amount);

    return {
      fee: parseFloat(fee.toFixed(2)),
      netAmount: parseFloat(Math.max(0, amount - fee).toFixed(2)),
      fee_type: row.fee_type,
      fee_amount: parseFloat(row.fee_amount),
      cyclosTransferTypeId: row.cyclosTransferTypeId || null,
      source: 'service_fee',
    };
  } catch (err) {
    logger.warn('Could not resolve agent fee, falling back to 1.5%', { agentId, error: err.message });
    const fee = amount * 0.015;
    return {
      fee: parseFloat(fee.toFixed(2)),
      netAmount: parseFloat((amount - fee).toFixed(2)),
      fee_type: 'PERCENTAGE',
      fee_amount: 1.5,
      cyclosTransferTypeId: null,
      source: 'default',
    };
  }
};
