import logger from '../utils/logger.js';
import {
  initiateMoneyCollection,
  getMoneyCollectionByReferenceId,
  getAllMoneyCollections,
  updateMoneyCollectionStatus,
  getMoneyCollectionByOperationRefAndAgent,
} from '../services/moneyCollectionService.js';
import { checkSpecificTransaction } from '../jobs/transactionStatusChecker.js';

/**
 * POST /money-collection/initiate
 * Initiate money collection from customer
 */
export const initiateCollection = async (req, res) => {
  try {
    const {
      provider,
      customerAccountNumber,
      customerName,
      currencyCode = 'RWF',
      amount,
      referenceId,
      additionalProperties,
    } = req.body;

    // Get agentId from authenticated user (JWT token)
    const agentId = req.user?.agentId || req.user?.id;
    const agentName = req.user?.name || 'Unknown Agent';

    // Validate required fields
    if (!provider || !customerAccountNumber || !customerName || !amount || !referenceId) {
      logger.warn('Invalid money collection request - missing required fields', {
        body: req.body,
        agentId,
      });

      return res.status(400).json({
        success: false,
        message: 'Invalid request. Required fields: provider, customerAccountNumber, customerName, amount, referenceId',
        errors: {
          provider: !provider ? 'Required' : undefined,
          customerAccountNumber: !customerAccountNumber ? 'Required' : undefined,
          customerName: !customerName ? 'Required' : undefined,
          amount: !amount ? 'Required' : undefined,
          referenceId: !referenceId ? 'Required' : undefined,
        },
      });
    }

    // Validate amount
    const amountValue = parseFloat(amount);
    if (isNaN(amountValue) || amountValue <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Invalid amount. Must be a positive number',
      });
    }

    logger.info('Processing money collection request', {
      referenceId,
      provider,
      customerAccountNumber,
      amount,
      agentId,
      agentName,
    });

    const existingTransaction = await getMoneyCollectionByReferenceId(referenceId);
    if (existingTransaction) {
      logger.warn('Duplicate referenceId for money collection request', {
        referenceId,
        agentId,
      });

      return res.status(400).json({
        success: false,
        message: 'referenceId already exists',
      });
    }

    // Call service to initiate collection
    const result = await initiateMoneyCollection({
      provider,
      customerAccountNumber,
      customerName,
      currencyCode,
      amount: amountValue,
      referenceId,
      agentId,
      additionalProperties: additionalProperties || {},
    });

    if (result.success) {
      return res.status(202).json({
        success: true,
        message: result.message,
        data: result.data,
      });
    } else {
      logger.error('Failed to initiate money collection', {
        error: result.error,
        referenceId,
      });

      return res.status(500).json({
        success: false,
        message: result.message,
        error: result.error,
      });
    }
  } catch (error) {
    logger.error('Error in initiateCollection controller', {
      error: error.message,
      stack: error.stack,
      body: req.body,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while initiating money collection',
      error: error.message,
    });
  }
};

/**
 * GET /money-collection/:referenceId
 * Get money collection transaction by reference ID
 */
export const getCollectionByReference = async (req, res) => {
  try {
    const { referenceId } = req.params;

    if (!referenceId) {
      return res.status(400).json({
        success: false,
        message: 'Reference ID is required',
      });
    }

    logger.info('Retrieving money collection transaction', {
      referenceId,
    });

    const transaction = await getMoneyCollectionByReferenceId(referenceId);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: transaction,
    });
  } catch (error) {
    logger.error('Error in getCollectionByReference controller', {
      error: error.message,
      stack: error.stack,
      params: req.params,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving transaction',
      error: error.message,
    });
  }
};

/**
 * GET /money-collection/agent/transactions
 * Get all transactions for authenticated agent
 */
export const getAgentCollections = async (req, res) => {
  try {
    const agentId = req.user?.agentId || req.user?.id;

    if (!agentId) {
      return res.status(401).json({
        success: false,
        message: 'Agent ID not found in token',
      });
    }

    const {
      status,
      provider,
      startDate,
      endDate,
      limit = 100,
      offset = 0,
    } = req.query;

    const filters = { agentId };
    if (status) filters.status = status;
    if (provider) filters.provider = provider;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    logger.info('Retrieving all collections for agent', {
      agentId,
      filters,
      limit,
      offset,
    });

    const transactions = await getAllMoneyCollections(
      filters,
      parseInt(limit),
      parseInt(offset)
    );

    return res.status(200).json({
      success: true,
      count: transactions.length,
      data: transactions,
      pagination: {
        limit: parseInt(limit),
        offset: parseInt(offset),
      },
    });
  } catch (error) {
    logger.error('Error in getAgentCollections controller', {
      error: error.message,
      stack: error.stack,
      agentId: req.user?.agentId,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving agent transactions',
      error: error.message,
    });
  }
};

/**
 * GET /money-collection
 * Get all money collection transactions with optional filters
 */
export const getAllCollections = async (req, res) => {
  try {
    const {
      status,
      provider,
      agentId,
      startDate,
      endDate,
      limit = 100,
      offset = 0,
    } = req.query;

    const filters = {};
    if (status) filters.status = status;
    if (provider) filters.provider = provider;
    if (agentId) filters.agentId = agentId;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    logger.info('Retrieving money collection transactions', {
      filters,
      limit,
      offset,
    });

    const transactions = await getAllMoneyCollections(
      filters,
      parseInt(limit),
      parseInt(offset)
    );

    return res.status(200).json({
      success: true,
      count: transactions.length,
      data: transactions,
      filters,
      pagination: {
        limit: parseInt(limit),
        offset: parseInt(offset),
      },
    });
  } catch (error) {
    logger.error('Error in getAllCollections controller', {
      error: error.message,
      stack: error.stack,
      query: req.query,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving transactions',
      error: error.message,
    });
  }
};

/**
 * PATCH /money-collection/:referenceId/status
 * Update money collection transaction status
 */
export const updateCollectionStatus = async (req, res) => {
  try {
    const { referenceId } = req.params;
    const { status, message } = req.body;

    if (!referenceId || !status) {
      return res.status(400).json({
        success: false,
        message: 'Reference ID and status are required',
      });
    }

    logger.info('Updating money collection status', {
      referenceId,
      status,
    });

    const result = await updateMoneyCollectionStatus(referenceId, status, message);

    if (result.success) {
      return res.status(200).json({
        success: true,
        message: result.message,
      });
    } else {
      return res.status(500).json({
        success: false,
        message: result.message,
        error: result.error,
      });
    }
  } catch (error) {
    logger.error('Error in updateCollectionStatus controller', {
      error: error.message,
      stack: error.stack,
      params: req.params,
      body: req.body,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while updating status',
      error: error.message,
    });
  }
};

/**
 * POST /money-collection/:referenceId/check-status
 * Manually check transaction status from Azampay
 */
export const checkTransactionStatus = async (req, res) => {
  try {
    const { referenceId } = req.params;

    if (!referenceId) {
      return res.status(400).json({
        success: false,
        message: 'Reference ID is required',
      });
    }

    logger.info('Manual transaction status check requested', {
      referenceId,
      agentId: req.user?.agentId,
    });

    const result = await checkSpecificTransaction(referenceId);

    if (result.success) {
      return res.status(200).json(result);
    } else {
      return res.status(404).json(result);
    }
  } catch (error) {
    logger.error('Error in checkTransactionStatus controller', {
      error: error.message,
      stack: error.stack,
      params: req.params,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while checking transaction status',
      error: error.message,
    });
  }
};

/**
 * GET /money-collection/operation/:operationReferenceId
 * Get transaction status and data by operation reference ID and agent ID
 */
export const getCollectionByOperationRef = async (req, res) => {
  try {
    const { operationReferenceId } = req.params;
    const agentId = req.user?.agentId || req.user?.id;

    if (!operationReferenceId) {
      return res.status(400).json({
        success: false,
        message: 'Operation Reference ID is required',
      });
    }

    if (!agentId) {
      return res.status(401).json({
        success: false,
        message: 'Agent ID not found in token',
      });
    }

    logger.info('Retrieving money collection transaction by operationReferenceId', {
      operationReferenceId,
      agentId,
    });

    const transaction = await getMoneyCollectionByOperationRefAndAgent(operationReferenceId, agentId);

    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found for this operation reference and agent',
      });
    }

    return res.status(200).json({
      success: true,
      data: transaction,
    });
  } catch (error) {
    logger.error('Error in getCollectionByOperationRef controller', {
      error: error.message,
      stack: error.stack,
      params: req.params,
      agentId: req.user?.agentId,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving transaction',
      error: error.message,
    });
  }
};
