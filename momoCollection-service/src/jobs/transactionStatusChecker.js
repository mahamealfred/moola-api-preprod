import cron from 'node-cron';
import axios from 'axios';
import logger from '../utils/logger.js';
import sequelize from '../db/config.js';
import { initiateMoneyCollection } from '../services/moneyCollectionService.js';

const AZAMPAY_AUTH_URL = process.env.AZAMPAY_AUTH_URL ;
const AZAMPAY_STATUS_URL = process.env.AZAMPAY_STATUS_URL ;
const AZAMPAY_APP_NAME = process.env.AZAMPAY_APP_NAME ;
const AZAMPAY_CLIENT_ID = process.env.AZAMPAY_CLIENT_ID;
const AZAMPAY_CLIENT_SECRET = process.env.AZAMPAY_CLIENT_SECRET;

const CYCLOS_URL = process.env.CYCLOS_URL;
const TOPUPUSER_USERNAME = process.env.TOPUPUSER_USERNAME;
const TOPUPUSER_PASS = process.env.TOPUPUSER_PASS;

// Token cache
let cachedToken = null;
let tokenExpiry = null;

/**
 * Generate authentication token from Azampay
 */
const generateAuthToken = async () => {
  try {
    // Check if we have a valid cached token
    if (cachedToken && tokenExpiry && new Date() < new Date(tokenExpiry)) {
      return cachedToken;
    }

    logger.info('Generating new Azampay authentication token for status check');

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
      return cachedToken;
    } else {
      throw new Error('Failed to generate token: ' + (response.data.message || 'Unknown error'));
    }
  } catch (error) {
    logger.error('Error generating Azampay auth token for status check', {
      error: error.message,
    });
    throw error;
  }
};

/**
 * Check transaction status from Azampay
 * @param {string} operationReferenceId - The Azampay reference ID
 * @param {string} provider - Payment provider (mtn, airtel)
 * @returns {Promise<Object>} - Transaction status response
 */
const checkTransactionStatus = async (operationReferenceId, provider) => {
  try {
    const authToken = await generateAuthToken();

    const statusUrl = `${AZAMPAY_STATUS_URL}/${operationReferenceId}?provider=${provider}`;

    logger.info('Checking transaction status', {
      operationReferenceId,
      provider,
    });

    const response = await axios.get(statusUrl, {
      headers: {
        'Authorization': `Bearer ${authToken}`,
      },
    });

    return {
      success: true,
      data: response.data,
    };
  } catch (error) {
    logger.error('Error checking transaction status', {
      error: error.message,
      operationReferenceId,
      provider,
      response: error.response?.data,
    });

    return {
      success: false,
      error: error.message,
      response: error.response?.data,
    };
  }
};

/**
 * Credit agent float account in Cyclos after successful collection
 * @param {Object} transaction - Transaction details
 * @returns {Promise<Object>} - Credit response
 */
const creditAgentFloatAccount = async (transaction) => {

  try {
    const { referenceId, operationReferenceId, agentId, amount, currencyCode, provider, customerAccountNumber, customerName, requestPayload } = transaction;

    logger.info('Crediting agent float account', {
      referenceId,
      agentId,
      amount,
    });

    // Extract transferTypeId from requestPayload.additionalProperties if present
    let transferTypeId = 129;
    try {
      let parsedPayload = requestPayload;
      if (typeof parsedPayload === 'string') {
        parsedPayload = JSON.parse(parsedPayload);
      }
      if (parsedPayload && parsedPayload.additionalProperties && parsedPayload.additionalProperties.transferTypeId) {
        transferTypeId = parsedPayload.additionalProperties.transferTypeId || 129;
      }
    } catch (e) {
      logger.warn('Could not parse transferTypeId from requestPayload, using default 129', { referenceId });
    }

    // Create Basic Auth
    const basicAuth = Buffer.from(`${TOPUPUSER_USERNAME}:${TOPUPUSER_PASS}`).toString('base64');
    let amountToCredit = amount - (amount * 0.015);
    console.log('Amount to credit after 1.5% fee deduction', amountToCredit);

    // Build custom values for Cyclos
    const customValues = [
      {
        internalName: 'Date_Time',
        fieldId: '98',
        value: new Date().toISOString().split('T')[0], // YYYY-MM-DD
      },
      {
        internalName: 'Funding_Source',
        fieldId: '99',
        value: provider.toUpperCase(), // MTN, AIRTEL
      },
      {
        internalName: 'Operator_Reference',
        fieldId: '100',
        value: operationReferenceId || referenceId,
      },
      {
        internalName: 'Net_amount',
        fieldId: '87',
        value: amount.toString(),
      },
      {
        internalName: 'Reference_Number',
        fieldId: '101',
        value: referenceId,
      },
      {
        internalName: 'Customer_Number',
        fieldId: '102',
        value: customerAccountNumber,
      },
      {
        internalName: 'Customer_Name',
        fieldId: '103',
        value: customerName,
      },
      {
        internalName: 'Status',
        fieldId: '104',
        value: 'Paid',
      },
      {
        internalName : "trans_id ",
        fieldId : "85",
        value : operationReferenceId || referenceId,
      }
    ];

    const payload = {
      toMemberId: agentId,
      amount: amountToCredit.toString(),
      transferTypeId: transferTypeId || 129,
      currencySymbol: currencyCode || 'Rwf',
      description: 'Corporate collection Top Up Payment',
      customValues,
    };
console.log('Payload for crediting agent float account', payload);
    const response = await axios.post(
      `${CYCLOS_URL}/rest/payments/confirmMemberPayment`,
      payload,
      {
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${basicAuth}`,
        },
        timeout: 30000,
      }
    );

    logger.info('Successfully credited agent float account', {
      referenceId,
      agentId,
      cyclosResponse: response.data,
    });

    return {
      success: true,
      transactionId: response.data?.transactionId || response.data?.id,
      data: response.data,
    };
  } catch (error) {
    logger.error('Error crediting agent float account', {
      error: error.message,
      response: error.response?.data,
      transaction,
    });

    return {
      success: false,
      error: error.message,
      response: error.response?.data,
    };
  }
};

/**
 * Update transaction status in database
 * @param {string} referenceId - System reference ID
 * @param {string} status - New status
 * @param {string} message - Status message
 * @param {Object} statusResponse - Full status response from Azampay
 * @param {string} transactionId - Cyclos transaction ID (optional)
 */
const updateTransactionStatus = async (referenceId, status, message, statusResponse = null, transactionId = null) => {
  try {
    const query = `
      UPDATE money_collection 
      SET status = ?, 
          message = ?,
          responsePayload = ?,
          transactionId = ?,
          updatedAt = NOW() 
      WHERE referenceId = ?
    `;

    await sequelize.query(query, {
      replacements: [
        status,
        message,
        statusResponse ? JSON.stringify(statusResponse) : null,
        transactionId,
        referenceId,
      ],
      type: sequelize.QueryTypes.UPDATE,
    });

    logger.info('Transaction status updated in database', {
      referenceId,
      status,
      transactionId,
    });
  } catch (error) {
    logger.error('Error updating transaction status in database', {
      error: error.message,
      referenceId,
    });
  }
};

/**
 * Process pending transactions and check their status
 */
const processPendingTransactions = async () => {
  try {
    // Get all pending transactions (with and without operationReferenceId)
    const query = `
      SELECT referenceId, operationReferenceId, provider, agentId, amount, currencyCode, customerAccountNumber, customerName, requestPayload, createdAt 
      FROM money_collection 
      WHERE status = 'pending' 
        AND createdAt >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
      LIMIT 50
    `;

    const pendingTransactions = await sequelize.query(query, {
      type: sequelize.QueryTypes.SELECT,
    });

    if (pendingTransactions.length === 0) {
      logger.info('No pending transactions to process');
      return;
    }

    logger.info(`Processing ${pendingTransactions.length} pending transactions`);

    // Process each transaction
    for (const transaction of pendingTransactions) {
      try {
        const { referenceId, operationReferenceId, provider } = transaction;

        // If no operationReferenceId, this means the initial checkout failed
        // Try to retry the checkout call
        if (!operationReferenceId) {
          logger.info('Retrying checkout for transaction without operationReferenceId', {
            referenceId,
          });

          try {
            // Parse the original request payload
            const requestPayload = transaction.requestPayload ? JSON.parse(transaction.requestPayload) : {};

            // Retry the money collection
            const retryResult = await initiateMoneyCollection({
              provider: transaction.provider,
              customerAccountNumber: transaction.customerAccountNumber,
              customerName: transaction.customerName,
              amount: transaction.amount,
              currencyCode: transaction.currencyCode || 'RWF',
              referenceId: transaction.referenceId, // Use same referenceId
              agentId: transaction.agentId,
              additionalProperties: requestPayload.additionalProperties || {},
            });

            if (retryResult.success) {
              logger.info('Successfully retried checkout', {
                referenceId,
                operationReferenceId: retryResult.data?.operationReferenceId,
              });
            } else {
              logger.warn('Retry checkout failed', {
                referenceId,
                error: retryResult.error,
              });
            }
          } catch (retryError) {
            logger.error('Error during checkout retry', {
              referenceId,
              error: retryError.message,
            });
          }

          // Add delay before next transaction
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        // Check status from Azampay for transactions with operationReferenceId
        const statusResult = await checkTransactionStatus(operationReferenceId, provider);

        if (!statusResult.success) {
          logger.warn('Failed to check transaction status', {
            referenceId,
            operationReferenceId,
          });
          continue;
        }

        const azampayStatus = statusResult.data;

        // Determine the new status based on Azampay response
        let newStatus = 'pending';
        let message = 'Transaction is pending';
        console.log('Azampay status response', azampayStatus);

        // Check if transaction was successful
        if (azampayStatus.transactionStatus === 'success') {
          newStatus = 'success';
          message = azampayStatus.message || 'Transaction completed successfully';
        } 
        // Check if transaction failed
        else if (azampayStatus.success === false || azampayStatus.transactionStatus === 'failure') {
          newStatus = 'failed';
          message = azampayStatus.message || 'Transaction failed';
        }
        // Check other possible status values
        else if (azampayStatus.transactionStatus === 'cancelled') {
          newStatus = 'failed';
          message = 'Transaction was cancelled';
        }

        // Only update if status has changed
        if (newStatus !== 'pending') {
          let cyclosTransactionId = null;

          // If successful, credit agent float account
          if (newStatus === 'success') {
            const creditResult = await creditAgentFloatAccount(transaction);
            
            if (creditResult.success) {
              cyclosTransactionId = creditResult.transactionId;
              logger.info('Agent float account credited successfully', {
                referenceId,
                cyclosTransactionId,
              });
            } else {
              logger.error('Failed to credit agent float account', {
                referenceId,
                error: creditResult.error,
              });
              // Still update status to success but without transactionId
            }
          }

          await updateTransactionStatus(referenceId, newStatus, message, azampayStatus, cyclosTransactionId);
          
          logger.info('Transaction status updated from pending', {
            referenceId,
            operationReferenceId,
            oldStatus: 'pending',
            newStatus,
            cyclosTransactionId,
          });
        }

        // Add small delay between requests to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 500));

      } catch (error) {
        logger.error('Error processing individual transaction', {
          error: error.message,
          transaction,
        });
      }
    }

    logger.info('Completed processing pending transactions');

  } catch (error) {
    logger.error('Error in processPendingTransactions', {
      error: error.message,
      stack: error.stack,
    });
  }
};

/**
 * Start the background job to check pending transactions
 */
export const startTransactionStatusChecker = () => {
  // Run every 1 minutes
  cron.schedule('*/1 * * * *', async () => {
    logger.info('Running scheduled transaction status check');
    await processPendingTransactions();
  });

  logger.info('Transaction status checker started - runs every 1 minutes');

  // Run immediately on startup
  setTimeout(async () => {
    logger.info('Running initial transaction status check');
    await processPendingTransactions();
  }, 10000); // Wait 10 seconds after startup
};

/**
 * Manual check for a specific transaction (can be called from API)
 * @param {string} referenceId - System reference ID
 */
export const checkSpecificTransaction = async (referenceId) => {
  try {
    // Get transaction details
    const query = `
      SELECT referenceId, operationReferenceId, provider, status 
      FROM money_collection 
      WHERE referenceId = ? 
      LIMIT 1
    `;

    const results = await sequelize.query(query, {
      replacements: [referenceId],
      type: sequelize.QueryTypes.SELECT,
    });

    if (results.length === 0) {
      return {
        success: false,
        message: 'Transaction not found',
      };
    }

    const transaction = results[0];

    if (!transaction.operationReferenceId) {
      return {
        success: false,
        message: 'No operation reference ID available',
      };
    }

    // Check status from Azampay
    const statusResult = await checkTransactionStatus(
      transaction.operationReferenceId,
      transaction.provider
    );

    if (!statusResult.success) {
      return {
        success: false,
        message: 'Failed to check transaction status from Azampay',
        error: statusResult.error,
      };
    }

    const azampayStatus = statusResult.data;

    // Determine the new status
    let newStatus = transaction.status;
    let message = 'Transaction status checked';

    if ( azampayStatus.transactionStatus === 'success') {
      newStatus = 'success';
      message = azampayStatus.message || 'Transaction completed successfully';
    } else if (azampayStatus.success === false || azampayStatus.transactionStatus === 'failure') {
      newStatus = 'failed';
      message = azampayStatus.message || 'Transaction failed';
    }

    // Update status if changed
    if (newStatus !== transaction.status) {
      await updateTransactionStatus(referenceId, newStatus, message, azampayStatus);
    }

    return {
      success: true,
      message: 'Transaction status checked successfully',
      data: {
        referenceId,
        oldStatus: transaction.status,
        newStatus,
        azampayResponse: azampayStatus,
      },
    };

  } catch (error) {
    logger.error('Error checking specific transaction', {
      error: error.message,
      referenceId,
    });

    return {
      success: false,
      message: 'Error checking transaction status',
      error: error.message,
    };
  }
};
