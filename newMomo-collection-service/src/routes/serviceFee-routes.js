import express from 'express';
import {
  createServiceFeeHandler,
  getAllServiceFeesHandler,
  getServiceFeeByIdHandler,
  getServiceFeeByAgentHandler,
  updateServiceFeeHandler,
  deleteServiceFeeHandler,
} from '../controllers/serviceFee-controller.js';
import { authenticateToken } from '../middleware/authMiddleware.js';

const router = express.Router();

// POST /api/service-fee — create a new fee config
router.post('/', authenticateToken, createServiceFeeHandler);

// GET /api/service-fee — list all (optional ?agentId= filter)
router.get('/', authenticateToken, getAllServiceFeesHandler);

// GET /api/service-fee/agent/:agentId — lookup by agentId
router.get('/agent/:agentId', authenticateToken, getServiceFeeByAgentHandler);

// GET /api/service-fee/:id
router.get('/:id', authenticateToken, getServiceFeeByIdHandler);

// PUT /api/service-fee/:id — update
router.put('/:id', authenticateToken, updateServiceFeeHandler);

// DELETE /api/service-fee/:id
router.delete('/:id', authenticateToken, deleteServiceFeeHandler);

export default router;
