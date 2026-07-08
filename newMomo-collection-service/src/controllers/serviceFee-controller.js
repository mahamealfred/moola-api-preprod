import * as svc from '../services/serviceFeeService.js';
import logger from '../utils/logger.js';

export const createServiceFeeHandler = async (req, res, next) => {
  try {
    const record = await svc.createServiceFee(req.body);
    return res.status(201).json({ success: true, message: 'Service fee created', data: record });
  } catch (err) {
    logger.error('createServiceFee error', { error: err.message });
    next(err);
  }
};

export const getAllServiceFeesHandler = async (req, res, next) => {
  try {
    const { agentId, limit = 100, offset = 0 } = req.query;
    const fees = await svc.getAllServiceFees({ agentId }, limit, offset);
    return res.json({ success: true, count: fees.length, data: fees });
  } catch (err) {
    next(err);
  }
};

export const getServiceFeeByIdHandler = async (req, res, next) => {
  try {
    const record = await svc.getServiceFeeById(req.params.id);
    if (!record) return res.status(404).json({ success: false, message: 'Service fee not found' });
    return res.json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};

export const getServiceFeeByAgentHandler = async (req, res, next) => {
  try {
    const record = await svc.getServiceFeeByAgentId(req.params.agentId);
    if (!record) return res.status(404).json({ success: false, message: 'No service fee configured for this agent' });
    return res.json({ success: true, data: record });
  } catch (err) {
    next(err);
  }
};

export const updateServiceFeeHandler = async (req, res, next) => {
  try {
    const record = await svc.updateServiceFee(req.params.id, req.body);
    if (!record) return res.status(404).json({ success: false, message: 'Service fee not found' });
    return res.json({ success: true, message: 'Service fee updated', data: record });
  } catch (err) {
    logger.error('updateServiceFee error', { error: err.message });
    next(err);
  }
};

export const deleteServiceFeeHandler = async (req, res, next) => {
  try {
    const deleted = await svc.deleteServiceFee(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Service fee not found' });
    return res.json({ success: true, message: 'Service fee deleted', data: deleted });
  } catch (err) {
    next(err);
  }
};
