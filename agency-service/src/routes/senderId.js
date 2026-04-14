import express from 'express';
import {
  createSenderId,
  getAllSenderIds,
  getSenderIdById,
  updateSenderId,
  deleteSenderId
} from '../controllers/senderId-controller.js';

const router = express.Router();

// Create a new sender ID
router.post('/', createSenderId);

// Get all sender IDs
router.get('/', getAllSenderIds);

// Get a sender ID by id
router.get('/:id', getSenderIdById);

// Update a sender ID by id
router.put('/:id', updateSenderId);

// Delete a sender ID by id
router.delete('/:id', deleteSenderId);

export default router;
