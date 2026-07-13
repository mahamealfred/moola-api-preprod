import axios from 'axios';
import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { addLog, STAGE } from '../utils/transactionLog.js';

const AZAMPAY_AUTH_URL = process.env.AZAMPAY_AUTH_URL;
const AZAMPAY_CHECKOUT_URL = process.env.AZAMPAY_CHECKOUT_URL;
const AZAMPAY_STATUS_URL = process.env.AZAMPAY_STATUS_URL;
const AZAMPAY_APP_NAME = process.env.AZAMPAY_APP_NAME;
const AZAMPAY_CLIENT_ID = process.env.AZAMPAY_CLIENT_ID;
const AZAMPAY_CLIENT_SECRET = process.env.AZAMPAY_CLIENT_SECRET;
const AZAMPAY_CALLBACK_URL = process.env.AZAMPAY_CALLBACK_URL;

// In-memory token cache
let cachedToken = null;
let tokenExpiry = null;

// Create axios instance with better configuration
const azampayClient = axios.create({
  timeout: 30000, // 30 seconds timeout
  maxRedirects: 5,
  maxContentLength: 50 * 1024 * 1024, // 50MB
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
  // Retry configuration
  retry: 3,
  retryDelay: 1000,
});

// Add retry interceptor
azampayClient.interceptors.response.use(
  response => response,
  async (error) => {
    const { config } = error;
    if (!config || !config.retry) {
      return Promise.reject(error);
    }
    
    config.retryCount = config.retryCount || 0;
    
    // Only retry on network errors or 5xx responses
    const isNetworkError = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code);
    const isServerError = error.response && error.response.status >= 500;
    
    if ((isNetworkError || isServerError) && config.retryCount < config.retry) {
      config.retryCount += 1;
      
      // Exponential backoff
      const delay = config.retryDelay * Math.pow(2, config.retryCount - 1);
      logger.warn(`Retrying request (${config.retryCount}/${config.retry}) after ${delay}ms`, {
        url: config.url,
        error: error.message
      });
      
      await new Promise(resolve => setTimeout(resolve, delay));
      return azampayClient(config);
    }
    
    return Promise.reject(error);
  }
);

const generateAuthToken = async () => {
  if (cachedToken && tokenExpiry && new Date() < new Date(tokenExpiry)) {
    return cachedToken;
  }

  try {
    const response = await azampayClient.post(
      AZAMPAY_AUTH_URL,
      { 
        appName: AZAMPAY_APP_NAME, 
        clientId: AZAMPAY_CLIENT_ID, 
        clientSecret: AZAMPAY_CLIENT_SECRET 
      }
    );

    if (response.data.success && response.data.data.accessToken) {
      cachedToken = response.data.data.accessToken;
      tokenExpiry = response.data.data.expire;
      logger.info('Azampay token generated successfully');
      return cachedToken;
    }

    throw new Error('Failed to generate Azampay token: ' + (response.data.message || 'Unknown error'));
  } catch (error) {
    logger.error('Error generating Azampay token', { error: error.message });
    throw error;
  }
};

export const initiateMoneyCollection = async (collectionData) => {
  const {
    provider,
    customerAccountNumber,
    customerName,
    currencyCode = 'RWF',
    amount,
    referenceId,
    agentId,
    callbackUrl = null,
    additionalProperties = {},
  } = collectionData;

  if (!provider || !customerAccountNumber || !customerName || !amount || !referenceId) {
    throw new Error('Missing required fields: provider, customerAccountNumber, customerName, amount, referenceId');
  }

  // Fetch transferTypeId from service_fee table
  let transferTypeId = null;
  try {
    const [row] = await sequelize.query(
      'SELECT cyclosTransferTypeId FROM service_fee WHERE agentId = ? LIMIT 1',
      { replacements: [agentId], type: sequelize.QueryTypes.SELECT }
    );
    if (row?.cyclosTransferTypeId) transferTypeId = row.cyclosTransferTypeId;
  } catch (err) {
    logger.warn('Could not fetch transferTypeId', { agentId, error: err.message });
  }

  addLog(referenceId, STAGE.INITIATED, `Collection initiated — ${provider} ${amount} RWF for ${customerName}`);

  let authToken;
  try {
    authToken = await generateAuthToken();
    addLog(referenceId, STAGE.AUTH_FETCHED, 'Provider auth token obtained');
  } catch (error) {
    logger.error('Failed to generate auth token', { referenceId, error: error.message });
    addLog(referenceId, STAGE.CHECKOUT_FAILED, `Auth token failed: ${error.message}`);
    // Store failed transaction
    await storeTransaction({
      referenceId, operationReferenceId: null, provider, customerAccountNumber,
      customerName, currencyCode, amount, status: 'failed', agentId, callbackUrl,
      message: `Auth failed: ${error.message}`,
      requestPayload: JSON.stringify(collectionData),
      responsePayload: JSON.stringify({ error: error.message }),
      additionalProperties: JSON.stringify({ ...additionalProperties, transferTypeId }),
    });
    
    return { 
      success: false, 
      message: 'Failed to authenticate with payment provider', 
      error: error.message 
    };
  }

  const checkoutPayload = {
    provider,
    merchantAccountNumber: customerAccountNumber,
    merchantName: customerName,
    currencyCode,
    amount: parseFloat(amount).toFixed(2),
    referenceId,
    callbackUrl: AZAMPAY_CALLBACK_URL,
    additionalProperties: { ...additionalProperties, transferTypeId },
  };

  logger.info('Calling Azampay checkout', { referenceId, provider, amount });
  addLog(referenceId, STAGE.CHECKOUT_SENT, `Sending checkout request to provider (${provider}, ${amount} RWF)`);

  let checkoutResponse;
  try {
    checkoutResponse = await azampayClient.post(AZAMPAY_CHECKOUT_URL, checkoutPayload, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
  } catch (error) {
    logger.error('Azampay checkout error', {
      referenceId,
      error: error.message,
      code: error.code,
      response: error.response?.data
    });

    const isNetworkError = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code);
    const status = isNetworkError ? 'pending' : 'failed';
    const rd = error.response?.data;
    const errorMessage =
      (typeof rd === 'string' ? rd : null) ||
      rd?.message || rd?.msg || rd?.error || rd?.description || rd?.detail ||
      error.message;
    logger.warn('Provider checkout rejection detail', { referenceId, httpStatus: error.response?.status, responseData: rd });
    addLog(referenceId, STAGE.CHECKOUT_FAILED, `Provider checkout error: ${errorMessage}`);

    // Store failed transaction
    await storeTransaction({
      referenceId, operationReferenceId: null, provider, customerAccountNumber,
      customerName, currencyCode, amount, status, agentId, callbackUrl,
      message: errorMessage,
      requestPayload: JSON.stringify(checkoutPayload),
      responsePayload: JSON.stringify({ 
        error: error.message,
        code: error.code,
        response: error.response?.data
      }),
      additionalProperties: JSON.stringify({ ...additionalProperties, transferTypeId }),
    });

    // If network error, queue for retry
    if (isNetworkError) {
      // You could implement a queue/retry mechanism here
      // For now, return with specific message
      return { 
        success: false, 
        message: 'Network error - transaction queued for retry', 
        error: error.message,
        queuedForRetry: true
      };
    }

    return {
      success: false,
      message: errorMessage,
      error: error.message
    };
  }

  // Process successful response
  // Log the raw response so we can see the provider's exact structure
  logger.info('Provider checkout raw response', {
    referenceId,
    httpStatus: checkoutResponse.status,
    data: JSON.stringify(checkoutResponse.data),
  });

  const d = checkoutResponse.data;
  const operationReferenceId =
    d?.data?.properties?.ReferenceID    ||
    d?.data?.referenceId                ||
    d?.data?.transactionId              ||
    d?.data?.pgReferenceId              ||
    d?.referenceId                      ||
    d?.transactionId                    ||
    null;

  logger.info('Extracted operationReferenceId', { referenceId, operationReferenceId });

  const status = d.success ? 'pending' : 'failed';
  const message = d.msg || d.message || d.description || '';

  if (status === 'pending') {
    addLog(referenceId, STAGE.CHECKOUT_SUCCESS,
      `Provider acknowledged — USSD prompt sent to ${customerName} (${customerAccountNumber})`,
      { operationReferenceId }
    );
  } else {
    addLog(referenceId, STAGE.CHECKOUT_FAILED, `Provider checkout rejected: ${message}`);
  }

  await storeTransaction({
    referenceId, operationReferenceId, provider, customerAccountNumber,
    customerName, currencyCode, amount, status, message, agentId, callbackUrl,
    requestPayload: JSON.stringify(checkoutPayload),
    responsePayload: JSON.stringify(checkoutResponse.data),
    additionalProperties: JSON.stringify({ ...additionalProperties, transferTypeId }),
  });

  logger.info('Collection initiated successfully', { 
    referenceId, 
    operationReferenceId, 
    status,
    message 
  });

  return {
    success: checkoutResponse.data.success !== false,
    message: checkoutResponse.data.success !== false ? 
      'Money collection initiated successfully' : 
      'Transaction initiated but may require follow-up',
    data: { 
      referenceId, 
      operationReferenceId, 
      status, 
      transactionMessage: message,
      transactionId: checkoutResponse.data?.data?.transactionId || null
    },
  };
};

const storeTransaction = async (data) => {
  const {
    referenceId, operationReferenceId = null, provider, customerAccountNumber,
    customerName, currencyCode, amount, status, message = null,
    agentId = null, callbackUrl = null, requestPayload = null,
    responsePayload = null, additionalProperties = null,
  } = data;

  const query = `
    INSERT INTO new_money_collection (
      referenceId, operationReferenceId, provider, customerAccountNumber,
      customerName, currencyCode, amount, status, message, agentId,
      callbackUrl, requestPayload, responsePayload, additionalProperties,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
    ON DUPLICATE KEY UPDATE
      operationReferenceId = VALUES(operationReferenceId),
      status = VALUES(status),
      message = VALUES(message),
      responsePayload = VALUES(responsePayload),
      updatedAt = NOW()
  `;

  try {
    const result = await sequelize.query(query, {
      replacements: [
        referenceId, operationReferenceId, provider, customerAccountNumber,
        customerName, currencyCode, amount, status, message, agentId,
        callbackUrl, requestPayload, responsePayload, additionalProperties,
      ],
      type: sequelize.QueryTypes.INSERT,
    });

    return { success: true, id: result[0], referenceId };
  } catch (error) {
    logger.error('Error storing transaction', { referenceId, error: error.message });
    throw error;
  }
};

export const getCollectionByReferenceId = async (referenceId) => {
  try {
    const results = await sequelize.query(
      'SELECT * FROM new_money_collection WHERE referenceId = ? LIMIT 1',
      { replacements: [referenceId], type: sequelize.QueryTypes.SELECT }
    );

    if (!results.length) return null;

    const record = results[0];
    ['requestPayload', 'responsePayload', 'additionalProperties'].forEach((f) => {
      if (record[f]) {
        try { record[f] = JSON.parse(record[f]); } catch (_) {}
      }
    });
    return record;
  } catch (error) {
    logger.error('Error fetching collection', { referenceId, error: error.message });
    throw error;
  }
};

export const updateCollectionStatus = async (referenceId, newStatus, message = null, responsePayload = null, transactionId = null) => {
  try {
    await sequelize.query(
      `UPDATE new_money_collection
       SET status = ?, message = ?, responsePayload = ?, transactionId = ?, updatedAt = NOW()
       WHERE referenceId = ?`,
      {
        replacements: [newStatus, message, responsePayload ? JSON.stringify(responsePayload) : null, transactionId, referenceId],
        type: sequelize.QueryTypes.UPDATE,
      }
    );
  } catch (error) {
    logger.error('Error updating collection status', { referenceId, newStatus, error: error.message });
    throw error;
  }
};

export const getAllCollections = async (filters = {}, limit = 100, offset = 0) => {
  try {
    // Step 1: fetch collections (plain query, no JOIN)
    let query = `SELECT id, referenceId, operationReferenceId, provider, customerAccountNumber,
      customerName, currencyCode, amount, status, message, agentId, transactionId,
      callbackUrl, additionalProperties, createdAt, updatedAt
      FROM new_money_collection WHERE 1=1`;
    const replacements = [];

    if (filters.status)    { query += ' AND status = ?';     replacements.push(filters.status); }
    if (filters.provider)  { query += ' AND provider = ?';   replacements.push(filters.provider); }
    if (filters.agentId)   { query += ' AND agentId = ?';    replacements.push(filters.agentId); }
    if (filters.startDate) { query += ' AND createdAt >= ?'; replacements.push(filters.startDate); }
    if (filters.endDate)   { query += ' AND createdAt <= ?'; replacements.push(filters.endDate); }

    query += ' ORDER BY createdAt DESC LIMIT ? OFFSET ?';
    replacements.push(limit, offset);

    const results = await sequelize.query(query, { replacements, type: sequelize.QueryTypes.SELECT });

    // Step 2: collect unique agentIds from this page
    const agentIds = [...new Set(results.map(r => r.agentId).filter(Boolean))];

    // Step 3: fetch the latest service_fee row per agent in one query
    const feeMap = {};
    if (agentIds.length > 0) {
      const fees = await sequelize.query(
        `SELECT agentId, agentName, fee_type, fee_amount
         FROM service_fee
         WHERE agentId IN (?)
         ORDER BY date DESC`,
        { replacements: [agentIds], type: sequelize.QueryTypes.SELECT }
      );
      // first occurrence per agentId is the most recent (ORDER BY date DESC)
      fees.forEach(f => { if (!feeMap[f.agentId]) feeMap[f.agentId] = f; });
    }

    // Step 4: enrich each row with agent name + computed fee
    return results.map((r) => {
      if (r.additionalProperties) {
        try { r.additionalProperties = JSON.parse(r.additionalProperties); } catch (_) {}
      }

      const sf = feeMap[r.agentId];
      const amount = Number(r.amount || 0);

      let fee_type   = 'PERCENTAGE';
      let fee_amount = 1.5;
      let fee        = parseFloat((amount * 0.015).toFixed(2));

      if (sf) {
        fee_type   = sf.fee_type;
        fee_amount = parseFloat(sf.fee_amount);
        fee = sf.fee_type === 'FIXED'
          ? fee_amount
          : parseFloat((amount * (fee_amount / 100)).toFixed(2));
      }

      return {
        ...r,
        agentName: sf?.agentName || null,
        fee_type,
        fee_amount,
        fee,
      };
    });
  } catch (error) {
    logger.error('Error fetching collections', { error: error.message });
    throw error;
  }
};

export const getAzampayAuthToken = generateAuthToken;

/**
 * Query the provider's status endpoint for a single transaction.
 * GET /api/v1/transaction/status/{operationReferenceId}?provider={provider}
 *
 * Uses plain axios (not azampayClient) so the retry interceptor never fires
 * on status checks — one attempt, 15s timeout, throw on failure.
 */
export const fetchAzampayTransactionStatus = async (operationReferenceId, provider) => {
  const authToken = await generateAuthToken();

  const url = `${AZAMPAY_STATUS_URL}/${operationReferenceId}`;
  const providerParam = (provider || '').toLowerCase();

  logger.info('Calling provider status endpoint', { url, operationReferenceId, provider: providerParam });

  const response = await axios.get(url, {
    params: { provider: providerParam },
    headers: { Authorization: `Bearer ${authToken}` },
    timeout: 5000,  // fail fast — test server often hangs
  });

  logger.info('Provider status response', {
    operationReferenceId,
    status: response.status,
    data: response.data,
  });

  return response.data;
};

// Utility function to retry failed transactions (can be called by a cron job)
export const retryFailedTransactions = async (maxRetries = 3) => {
  try {
    // Get pending transactions that haven't been retried too many times
    const pendingTransactions = await sequelize.query(
      `SELECT * FROM new_money_collection 
       WHERE status = 'pending' 
       AND retryCount < ? 
       AND updatedAt < DATE_SUB(NOW(), INTERVAL 5 MINUTE)
       ORDER BY createdAt ASC 
       LIMIT 100`,
      { replacements: [maxRetries], type: sequelize.QueryTypes.SELECT }
    );

    logger.info(`Found ${pendingTransactions.length} transactions to retry`);

    const results = [];
    for (const transaction of pendingTransactions) {
      try {
        // Re-initiate the collection
        const collectionData = {
          provider: transaction.provider,
          customerAccountNumber: transaction.customerAccountNumber,
          customerName: transaction.customerName,
          currencyCode: transaction.currencyCode,
          amount: transaction.amount,
          referenceId: transaction.referenceId,
          agentId: transaction.agentId,
          callbackUrl: transaction.callbackUrl,
          additionalProperties: transaction.additionalProperties,
        };

        const result = await initiateMoneyCollection(collectionData);
        
        // Update retry count
        await sequelize.query(
          `UPDATE new_money_collection 
           SET retryCount = retryCount + 1, updatedAt = NOW()
           WHERE referenceId = ?`,
          { replacements: [transaction.referenceId], type: sequelize.QueryTypes.UPDATE }
        );

        results.push({ referenceId: transaction.referenceId, success: result.success });
      } catch (error) {
        logger.error(`Retry failed for transaction ${transaction.referenceId}`, { error: error.message });
        results.push({ referenceId: transaction.referenceId, success: false, error: error.message });
      }
    }

    return results;
  } catch (error) {
    logger.error('Error in retryFailedTransactions', { error: error.message });
    throw error;
  }
};

// Add retry count column to table if not exists
export const ensureRetryColumn = async () => {
  try {
    await sequelize.query(
      `ALTER TABLE new_money_collection ADD COLUMN retryCount INT DEFAULT 0;`,
      { type: sequelize.QueryTypes.RAW }
    );
    logger.info('Added retryCount column to new_money_collection table');
  } catch (error) {
    // Column might already exist
    if (!error.message.includes('Duplicate column name')) {
      logger.warn('Could not add retryCount column', { error: error.message });
    }
  }
};