import logger from '../utils/logger.js';
import {
  storeCallbackNotification,
  getCallbackNotification,
  getAllCallbackNotifications,
  updateCallbackNotificationStatus,
} from '../services/notificationService.js';

/**
 * POST /callback
 * Receive and store callback notifications from payment providers
 */
export const receiveCallback = async (req, res) => {
  try {
    const callbackData = req.body;

    logger.info('Received callback notification', {
      initiatorReferenceId: callbackData.initiatorReferenceId,
      status: callbackData.status,
      operator: callbackData.operator,
    });

    // Validate request body
    //const { initiatorReferenceId, amount, status } = callbackData;

    // if (!initiatorReferenceId || !amount || !status) {
    //   logger.warn('Invalid callback payload - missing required fields', {
    //     body: callbackData,
    //   });

    //   return res.status(400).json({
    //     success: false,
    //     message: 'Invalid callback payload. Required fields: initiatorReferenceId, amount, status',
    //     errors: {
    //       initiatorReferenceId: !initiatorReferenceId ? 'Required' : undefined,
    //       amount: !amount ? 'Required' : undefined,
    //       status: !status ? 'Required' : undefined,
    //     },
    //   });
    // }

    // Store the callback notification
    const result = await storeCallbackNotification(callbackData);

    if (result.success) {
      return res.status(201).json({
        success: true,
        message: 'Callback notification received and stored successfully',
        data: {
          id: result.id,
          initiatorReferenceId: result.initiatorReferenceId,
        },
      });
    } else {
      logger.error('Failed to store callback notification', {
        error: result.error,
        callbackData,
      });

      // Return 400 for validation errors, 500 for other errors
      const statusCode = result.error && result.error.toLowerCase().includes('validation') ? 400 : 500;

      return res.status(statusCode).json({
        success: false,
        message: result.message,
        error: result.error,
      });
    }
  } catch (error) {
    logger.error('Error in receiveCallback controller', {
      error: error.message,
      stack: error.stack,
      body: req.body,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while processing callback',
      error: error.message,
    });
  }
};

/**
 * GET /callback/:initiatorReferenceId
 * Retrieve a specific callback notification
 */
export const getCallback = async (req, res) => {
  try {
    const { initiatorReferenceId } = req.params;

    if (!initiatorReferenceId) {
      return res.status(400).json({
        success: false,
        message: 'initiatorReferenceId is required',
      });
    }

    const result = await getCallbackNotification(initiatorReferenceId);

    if (!result) {
      return res.status(404).json({
        success: false,
        message: 'Callback notification not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    logger.error('Error in getCallback controller', {
      error: error.message,
      initiatorReferenceId: req.params.initiatorReferenceId,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving callback',
      error: error.message,
    });
  }
};

/**
 * GET /callbacks
 * Retrieve all callback notifications with optional filtering
 */
export const getCallbacks = async (req, res) => {
  try {
    const {
      status,
      operator,
      startDate,
      endDate,
      limit = 100,
      offset = 0,
    } = req.query;

    const filters = {};
    if (status) filters.status = status;
    if (operator) filters.operator = operator;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    const results = await getAllCallbackNotifications(
      filters,
      parseInt(limit, 10),
      parseInt(offset, 10)
    );

    return res.status(200).json({
      success: true,
      data: results,
      pagination: {
        limit: parseInt(limit, 10),
        offset: parseInt(offset, 10),
        count: results.length,
      },
    });
  } catch (error) {
    logger.error('Error in getCallbacks controller', {
      error: error.message,
      query: req.query,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while retrieving callbacks',
      error: error.message,
    });
  }
};

/**
 * PUT /callback/:id/status
 * Update callback notification status
 */
export const updateCallbackStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status: newStatus } = req.body;

    if (!id || !newStatus) {
      return res.status(400).json({
        success: false,
        message: 'id and status are required',
      });
    }

    const result = await updateCallbackNotificationStatus(id, newStatus);

    if (result.success) {
      return res.status(200).json({
        success: true,
        message: 'Callback notification status updated',
        data: {
          id,
          status: newStatus,
        },
      });
    } else {
      return res.status(500).json({
        success: false,
        message: result.message,
        error: result.error,
      });
    }
  } catch (error) {
    logger.error('Error in updateCallbackStatus controller', {
      error: error.message,
      id: req.params.id,
      newStatus: req.body.status,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error while updating callback status',
      error: error.message,
    });
  }
};
