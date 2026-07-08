import rateLimit from 'express-rate-limit';
import logger from '../utils/logger.js';

export const collectionRateLimiter = () => {
  return rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => {
      const agentId = req.user?.agentId || req.ip;
      const phone = req.body?.customerAccountNumber || '';
      return `${agentId}:${phone}`;
    },
    handler: (req, res) => {
      logger.warn('Collection rate limit exceeded', {
        agentId: req.user?.agentId,
        ip: req.ip,
      });
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please wait before trying again.',
      });
    },
  });
};
