import express from 'express';
import {
  initiateCollection,
  getCollectionByReference,
  getAllCollections,
  updateCollectionStatus,
  checkTransactionStatus,
  getCollectionByOperationRef,
  getAgentCollections,
} from '../controllers/moneycollection-controller.js';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { checkAccountBalanceCollection } from '../middleware/accountBalanceCheckerCollection.js';
import { collectionRateLimiter } from '../middleware/collectionRateLimiter.js';

const router = express.Router();

/**
 * @route   POST /api/money-collection/initiate
 * @desc    Initiate money collection from customer
 * @access  Protected (requires JWT token)
 */
router.post('/initiate', authenticateToken, collectionRateLimiter(), checkAccountBalanceCollection, initiateCollection);

/**
 * @route   GET /api/money-collection/agent/transactions
 * @desc    Get all transactions for authenticated agent
 * @access  Protected (requires JWT token)
 */
router.get('/agent/transactions', authenticateToken, getAgentCollections);

/**
 * @route   GET /api/money-collection/:referenceId
 * @desc    Get money collection transaction by reference ID
 * @access  Protected (requires JWT token)
 */
router.get('/:referenceId', authenticateToken, getCollectionByReference);

/**
 * @route   GET /api/money-collection
 * @desc    Get all money collection transactions with filters
 * @access  Protected (requires JWT token)
 */
router.get('/', getAllCollections);

/**
 * @route   PATCH /api/money-collection/:referenceId/status
 * @desc    Update money collection transaction status
 * @access  Protected (requires JWT token)
 */
router.patch('/:referenceId/status', authenticateToken, updateCollectionStatus);

/**
 * @route   POST /api/money-collection/:referenceId/check-status
 * @desc    Manually check transaction status from Azampay
 * @access  Protected (requires JWT token)
 */
router.post('/:referenceId/check-status', authenticateToken, checkTransactionStatus);

/**
 * @route   GET /api/money-collection/operation/:operationReferenceId
 * @desc    Get transaction by operation reference ID and agent ID from token
 * @access  Protected (requires JWT token)
 */
router.get('/operation/:operationReferenceId', authenticateToken, getCollectionByOperationRef);

export default router;
