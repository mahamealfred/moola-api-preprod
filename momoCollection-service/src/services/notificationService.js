import logger from '../utils/logger.js';
import sequelize from '../db/config.js';

/**
 * Store callback notification from payment provider
 * @param {Object} callbackData - The callback payload
 * @returns {Promise<Object>} - Result of the insert operation
 */
export const storeCallbackNotification = async (callbackData) => {
  try {
    const {
      additionalProperties = null,
      initiatorReferenceId = null,
      fspReferenceId = null,
      pgReferenceId = null,
      amount = null,
      status = null,
      message = null,
      operator = null,
    } = callbackData || {};

    // Validate required fields
    // if (!initiatorReferenceId || !amount || !status) {
    //   throw new Error('Missing required fields: initiatorReferenceId, amount, status');
    // }

    // For additionalProperties, store as JSON string only if it's an object
    let additionalPropertiesValue = null;
    // if (additionalProperties) {
    //   if (typeof additionalProperties === 'string') {
    //     additionalPropertiesValue = additionalProperties;
    //   } else {
    //     additionalPropertiesValue = JSON.stringify(additionalProperties);
    //   }
    // }

    const query = `
      INSERT INTO collection_notification (
        initiatorReferenceId,
        fspReferenceId,
        pgReferenceId,
        amount,
        status,
        message,
        operator,
        additionalProperties,
        createdAt,
        updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
    `;

    const result = await sequelize.query(query, {
      replacements: [
        initiatorReferenceId,
        fspReferenceId,
        pgReferenceId,
        amount,
        status,
        message,
        operator,
        additionalPropertiesValue,
      ],
      type: sequelize.QueryTypes.INSERT
    });

    logger.info(`Callback notification stored successfully`, {
      initiatorReferenceId,
      status,
      insertId: result[0],
    });

    return {
      success: true,
      message: 'Callback notification stored successfully',
      id: result[0],
      initiatorReferenceId,
    };
  } catch (error) {
    logger.error('Error storing callback notification', {
      error: error.message,
      stack: error.stack,
      code: error.code,
      sql: error.sql,
      callbackData,
    });

    return {
      success: false,
      message: 'Failed to store callback notification',
      error: error.message,
      details: error.code || 'Unknown error',
    };
  }
};

/**
 * Retrieve callback notification by initiator reference ID
 * @param {string} initiatorReferenceId - The initiator reference ID
 * @returns {Promise<Object|null>} - The callback record or null
 */
export const getCallbackNotification = async (initiatorReferenceId) => {
  try {
    const query = `
      SELECT * FROM collection_notification 
      WHERE initiatorReferenceId = ?
      LIMIT 1
    `;

    const results = await sequelize.query(query, {
      replacements: [initiatorReferenceId],
      type: sequelize.QueryTypes.SELECT
    });

    if (results.length > 0) {
      const record = results[0];
      
      // Parse additionalProperties if it exists
      if (record.additionalProperties) {
        try {
          record.additionalProperties = JSON.parse(record.additionalProperties);
        } catch (parseError) {
          logger.warn('Failed to parse additionalProperties JSON', {
            initiatorReferenceId,
          });
        }
      }

      return record;
    }

    return null;
  } catch (error) {
    logger.error('Error retrieving callback notification', {
      error: error.message,
      initiatorReferenceId,
    });

    throw error;
  }
};

/**
 * Get all callback notifications with optional filtering
 * @param {Object} filters - Optional filters (status, operator, etc.)
 * @param {number} limit - Number of records to return (default: 100)
 * @param {number} offset - Offset for pagination (default: 0)
 * @returns {Promise<Array>} - Array of callback records
 */
export const getAllCallbackNotifications = async (filters = {}, limit = 100, offset = 0) => {
  try {
    let query = 'SELECT * FROM collection_notification WHERE 1=1';
    const replacements = [];

    if (filters.status) {
      query += ' AND status = ?';
      replacements.push(filters.status);
    }

    if (filters.operator) {
      query += ' AND operator = ?';
      replacements.push(filters.operator);
    }

    if (filters.startDate) {
      query += ' AND receivedAt >= ?';
      replacements.push(filters.startDate);
    }

    if (filters.endDate) {
      query += ' AND receivedAt <= ?';
      replacements.push(filters.endDate);
    }

    query += ' ORDER BY receivedAt DESC LIMIT ? OFFSET ?';
    replacements.push(limit, offset);

    const results = await sequelize.query(query, {
      replacements,
      type: sequelize.QueryTypes.SELECT
    });

    // Parse additionalProperties for all records
    return results.map((record) => {
      if (record.additionalProperties) {
        try {
          record.additionalProperties = JSON.parse(record.additionalProperties);
        } catch (parseError) {
          logger.warn('Failed to parse additionalProperties JSON', {
            id: record.id,
          });
        }
      }
      return record;
    });
  } catch (error) {
    logger.error('Error retrieving callback notifications', {
      error: error.message,
      filters,
    });

    throw error;
  }
};

/**
 * Update callback notification status
 * @param {number} id - The callback notification ID
 * @param {string} newStatus - The new status
 * @returns {Promise<Object>} - Result of the update operation
 */
export const updateCallbackNotificationStatus = async (id, newStatus) => {
  try {
    const query = `
      UPDATE collection_notification 
      SET status = ?, updatedAt = NOW() 
      WHERE id = ?
    `;

    const result = await sequelize.query(query, {
      replacements: [newStatus, id],
      type: sequelize.QueryTypes.UPDATE
    });

    logger.info('Callback notification status updated', {
      id,
      newStatus,
    });

    return {
      success: true,
      message: 'Status updated successfully',
      affectedRows: result[0],
    };
  } catch (error) {
    logger.error('Error updating callback notification status', {
      error: error.message,
      id,
      newStatus,
    });

    return {
      success: false,
      message: 'Failed to update status',
      error: error.message,
    };
  }
};
