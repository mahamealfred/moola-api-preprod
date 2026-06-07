import axios from 'axios';
import logger from '../utils/logger.js';
import sequelize from '../db/config.js';

// Configuration - move these to environment variables
const AZAMPAY_AUTH_URL = process.env.AZAMPAY_AUTH_URL;
const AZAMPAY_CHECKOUT_URL = process.env.AZAMPAY_CHECKOUT_URL;
const AZAMPAY_APP_NAME = process.env.AZAMPAY_APP_NAME;
const AZAMPAY_CLIENT_ID = process.env.AZAMPAY_CLIENT_ID;
const AZAMPAY_CLIENT_SECRET = process.env.AZAMPAY_CLIENT_SECRET;

// Token cache (in-memory)
let cachedToken = null;
let tokenExpiry = null;

/**
 * Generate authentication token from Azampay
 * @returns {Promise<string>} - Access token
 */
const generateAuthToken = async () => {
  try {
    // Check if we have a valid cached token
    if (cachedToken && tokenExpiry && new Date() < new Date(tokenExpiry)) {
      logger.info('Using cached Azampay token');
      return cachedToken;
    }

    logger.info('Generating new Azampay authentication token');

    const response = await axios.post(
      AZAMPAY_AUTH_URL,
      {
        appName: AZAMPAY_APP_NAME,
        clientId: AZAMPAY_CLIENT_ID,
        clientSecret: AZAMPAY_CLIENT_SECRET,
      },
      {
        headers: {
          'Content-Type': 'application/json',
        },
      }
    );

    if (response.data.success && response.data.data.accessToken) {
      cachedToken = response.data.data.accessToken;
      tokenExpiry = response.data.data.expire;

      logger.info('Azampay token generated successfully', {
        validFrom: response.data.data.validFrom,
        expire: response.data.data.expire,
      });

      return cachedToken;
    } else {
      throw new Error('Failed to generate token: ' + (response.data.message || 'Unknown error'));
    }
  } catch (error) {
    logger.error('Error generating Azampay auth token', {
      error: error.message,
      response: error.response?.data,
    });
    throw new Error('Authentication failed: ' + error.message);
  }
};

/**
 * Initiate money collection from customer
 * @param {Object} collectionData - Collection request data
 * @returns {Promise<Object>} - Result of the collection request
 */
export const initiateMoneyCollection = async (collectionData) => {
  try {
    const {
      provider,
      customerAccountNumber,
      customerName,
      currencyCode = 'RWF',
      amount,
      referenceId,
      agentId,
      additionalProperties = {},
    } = collectionData;

    // Validate required fields
    if (!provider || !customerAccountNumber || !customerName || !amount || !referenceId) {
      throw new Error('Missing required fields: provider, customerAccountNumber, customerName, amount, referenceId');
    }

    // Step 1: Fetch transferTypeId (cyclosTransferTypeId) from service_fee table using agentId
    let transferTypeId = null;
    try {
      const [serviceFeeRows] = await sequelize.query(
        'SELECT cyclosTransferTypeId FROM service_fee WHERE agentId = ? LIMIT 1',
        {
          replacements: [agentId],
          type: sequelize.QueryTypes.SELECT,
        }
      );
      if (serviceFeeRows && serviceFeeRows.cyclosTransferTypeId) {
        transferTypeId = serviceFeeRows.cyclosTransferTypeId;
      }
    } catch (err) {
      logger.warn('Could not fetch transferTypeId from service_fee', { agentId, error: err.message });
    }

    // Step 2: Get authentication token
    logger.info('Initiating money collection', {
      provider,
      customerAccountNumber,
      amount,
      referenceId,
      agentId,
      transferTypeId,
    });

    const authToken = await generateAuthToken();

    // Step 3: Call checkout endpoint to initiate collection
    const checkoutPayload = {
      provider,
      merchantAccountNumber: customerAccountNumber,
      merchantName: customerName,
      currencyCode,
      amount: parseFloat(amount).toFixed(2),
      referenceId,
      additionalProperties: {
        ...additionalProperties,
        transferTypeId,
      },
    };

    logger.info('Calling Azampay checkout endpoint', {
      referenceId,
      provider,
      amount,
      transferTypeId,
    });

    const checkoutResponse = await axios.post(
      AZAMPAY_CHECKOUT_URL,
      checkoutPayload,
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
      }
    );

    // Step 4: Store the transaction in database
    const operationReferenceId = checkoutResponse.data?.data?.properties?.ReferenceID || null;
    const status = checkoutResponse.data.success ? 'pending' : 'failed';
    const message = checkoutResponse.data.msg || checkoutResponse.data.message || '';

    await storeMoneyCollectionTransaction({
      referenceId,
      operationReferenceId,
      provider,
      customerAccountNumber,
      customerName,
      currencyCode,
      amount,
      status,
      message,
      agentId,
      requestPayload: JSON.stringify(checkoutPayload),
      responsePayload: JSON.stringify(checkoutResponse.data),
      additionalProperties: JSON.stringify({ ...additionalProperties, transferTypeId }),
    });

    logger.info('Money collection request sent successfully', {
      referenceId,
      operationReferenceId,
      status,
      transferTypeId,
    });

    return {
      success: true,
      message: 'Money collection initiated successfully',
      data: {
        referenceId,
        operationReferenceId,
        status,
        transactionMessage: message,
        response: checkoutResponse.data,
        transferTypeId,
      },
    };
  } catch (error) {
    logger.error('Error initiating money collection', {
      error: error.message,
      stack: error.stack,
      response: error.response?.data,
      collectionData,
    });

    // Try to store transaction if we have enough data
    // For network errors, save as 'pending' so background job can retry
    // For API/validation errors, save as 'failed'
    if (collectionData.referenceId) {
      try {
        const isNetworkError = error.code === 'ENOTFOUND' ||
          error.code === 'EAI_AGAIN' ||
          error.code === 'ECONNREFUSED' ||
          error.code === 'ETIMEDOUT' ||
          error.message.includes('getaddrinfo') ||
          error.message.includes('ECONNRESET');

        const status = isNetworkError ? 'pending' : 'failed';

        await storeMoneyCollectionTransaction({
          referenceId: collectionData.referenceId,
          operationReferenceId: null,
          provider: collectionData.provider,
          customerAccountNumber: collectionData.customerAccountNumber,
          customerName: collectionData.customerName,
          currencyCode: collectionData.currencyCode || 'RWF',
          amount: collectionData.amount,
          status,
          message: isNetworkError ? `Network error - will retry: ${error.message}` : error.message,
          agentId: collectionData.agentId,
          requestPayload: JSON.stringify(collectionData),
          responsePayload: JSON.stringify({ error: error.message, code: error.code }),
          additionalProperties: JSON.stringify(collectionData.additionalProperties || {}),
        });

        logger.info(`Transaction stored with status: ${status}`, {
          referenceId: collectionData.referenceId,
          isNetworkError,
          errorCode: error.code,
        });
      } catch (dbError) {
        logger.error('Failed to store transaction', {
          error: dbError.message,
        });
      }
    }
console.log('Error initiating money collection:', error.message);
    return {
      success: false,
      message: 'Failed to initiate money collection',
      error: error.message,
      details: error.response?.data || error.message,
    };
  }
};

/**
 * Store money collection transaction in database
 * @param {Object} transactionData - Transaction data to store
 * @returns {Promise<Object>} - Result of the insert operation
 */
const storeMoneyCollectionTransaction = async (transactionData) => {
  try {
    const {
      referenceId,
      operationReferenceId = null,
      provider,
      customerAccountNumber,
      customerName,
      currencyCode,
      amount,
      status,
      message = null,
      agentId = null,
      requestPayload = null,
      responsePayload = null,
      additionalProperties = null,
    } = transactionData;

    const query = `
      INSERT INTO money_collection (
        referenceId,
        operationReferenceId,
        provider,
        customerAccountNumber,
        customerName,
        currencyCode,
        amount,
        status,
        message,
        agentId,
        requestPayload,
        responsePayload,
        additionalProperties,
        createdAt,
        updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
    `;

    const result = await sequelize.query(query, {
      replacements: [
        referenceId,
        operationReferenceId,
        provider,
        customerAccountNumber,
        customerName,
        currencyCode,
        amount,
        status,
        message,
        agentId,
        requestPayload,
        responsePayload,
        additionalProperties,
      ],
      type: sequelize.QueryTypes.INSERT,
    });

    logger.info('Money collection transaction stored successfully', {
      referenceId,
      operationReferenceId,
      status,
      insertId: result[0],
    });

    return {
      success: true,
      id: result[0],
      referenceId,
    };
  } catch (error) {
    logger.error('Error storing money collection transaction', {
      error: error.message,
      stack: error.stack,
      transactionData,
    });

    throw error;
  }
};

/**
 * Get money collection transaction by reference ID
 * @param {string} referenceId - The reference ID
 * @returns {Promise<Object|null>} - Transaction record or null
 */
export const getMoneyCollectionByReferenceId = async (referenceId) => {
  try {
    const query = `
      SELECT * FROM money_collection 
      WHERE referenceId = ?
      LIMIT 1
    `;

    const results = await sequelize.query(query, {
      replacements: [referenceId],
      type: sequelize.QueryTypes.SELECT,
    });

    if (results.length > 0) {
      const record = results[0];

      // Parse JSON fields
      ['requestPayload', 'responsePayload', 'additionalProperties'].forEach((field) => {
        if (record[field]) {
          try {
            record[field] = JSON.parse(record[field]);
          } catch (e) {
            logger.warn(`Failed to parse ${field}`, { referenceId });
          }
        }
      });

      return record;
    }

    return null;
  } catch (error) {
    logger.error('Error retrieving money collection transaction', {
      error: error.message,
      referenceId,
    });

    throw error;
  }
};

/**
 * Update money collection transaction status
 * @param {string} referenceId - The reference ID
 * @param {string} newStatus - The new status
 * @param {string} message - Optional status message
 * @returns {Promise<Object>} - Result of the update operation
 */
export const updateMoneyCollectionStatus = async (referenceId, newStatus, message = null) => {
  try {
    const query = `
      UPDATE money_collection 
      SET status = ?, message = ?, updatedAt = NOW() 
      WHERE referenceId = ?
    `;

    const result = await sequelize.query(query, {
      replacements: [newStatus, message, referenceId],
      type: sequelize.QueryTypes.UPDATE,
    });

    logger.info('Money collection status updated', {
      referenceId,
      newStatus,
      affectedRows: result[0],
    });

    return {
      success: true,
      message: 'Status updated successfully',
      affectedRows: result[0],
    };
  } catch (error) {
    logger.error('Error updating money collection status', {
      error: error.message,
      referenceId,
      newStatus,
    });

    return {
      success: false,
      message: 'Failed to update status',
      error: error.message,
    };
  }
};

/**
 * Get all money collection transactions with optional filtering
 * @param {Object} filters - Optional filters
 * @param {number} limit - Number of records to return
 * @param {number} offset - Offset for pagination
 * @returns {Promise<Array>} - Array of transaction records
 */
export const getAllMoneyCollections = async (filters = {}, limit = 100, offset = 0) => {
  try {
    let query = `SELECT 
      id, referenceId, operationReferenceId, provider, 
      customerAccountNumber, customerName, currencyCode, amount, 
      status, message, agentId, transactionId, additionalProperties,
      createdAt, updatedAt
    FROM money_collection WHERE 1=1`;
    const replacements = [];

    if (filters.status) {
      query += ' AND status = ?';
      replacements.push(filters.status);
    }

    if (filters.provider) {
      query += ' AND provider = ?';
      replacements.push(filters.provider);
    }

    if (filters.agentId) {
      query += ' AND agentId = ?';
      replacements.push(filters.agentId);
    }

    if (filters.startDate) {
      query += ' AND createdAt >= ?';
      replacements.push(filters.startDate);
    }

    if (filters.endDate) {
      query += ' AND createdAt <= ?';
      replacements.push(filters.endDate);
    }

    query += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
    replacements.push(limit, offset);

    const results = await sequelize.query(query, {
      replacements,
      type: sequelize.QueryTypes.SELECT,
    });

    // Parse additionalProperties only
    return results.map((record) => {
      if (record.additionalProperties) {
        try {
          record.additionalProperties = JSON.parse(record.additionalProperties);
        } catch (e) {
          logger.warn('Failed to parse additionalProperties', { id: record.id });
        }
      }
      return record;
    });
  } catch (error) {
    logger.error('Error retrieving money collection transactions', {
      error: error.message,
      filters,
    });

    throw error;
  }
};

/**
 * Get money collection transaction by operation reference ID and agent ID
 * @param {string} operationReferenceId - The Azampay operation reference ID
 * @param {string} agentId - The agent ID
 * @returns {Promise<Object|null>} - Transaction record or null
 */
export const getMoneyCollectionByOperationRefAndAgent = async (operationReferenceId, agentId) => {
  try {
    const query = `
      SELECT 
        id, referenceId, operationReferenceId, provider, 
        customerAccountNumber, customerName, currencyCode, amount, 
        status, message, agentId, transactionId, additionalProperties,
        createdAt, updatedAt
      FROM money_collection 
      WHERE operationReferenceId = ? AND agentId = ?
      LIMIT 1
    `;

    const results = await sequelize.query(query, {
      replacements: [operationReferenceId, agentId],
      type: sequelize.QueryTypes.SELECT,
    });

    if (results.length > 0) {
      const record = results[0];

      // Parse additionalProperties only
      if (record.additionalProperties) {
        try {
          record.additionalProperties = JSON.parse(record.additionalProperties);
        } catch (e) {
          logger.warn('Failed to parse additionalProperties', { operationReferenceId });
        }
      }

      return record;
    }

    return null;
  } catch (error) {
    logger.error('Error retrieving money collection transaction by operationReferenceId', {
      error: error.message,
      operationReferenceId,
      agentId,
    });

    throw error;
  }
};
