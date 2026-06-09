import Redis from "ioredis";
import logger from "../utils/logger.js";

const redisClient = new Redis(process.env.REDIS_URL);

/**
 * Blocks duplicate collection initiation only when both referenceId
 * and customerAccountNumber (phone) are identical within a 5-minute window.
 */
export const collectionRateLimiter = () => {
  return async (req, res, next) => {
    try {
      const { customerAccountNumber, referenceId } = req.body;

      if (!referenceId || !customerAccountNumber) {
        return next();
      }

      const dedupKey = `collection_dedup:${referenceId}:${customerAccountNumber}`;

      const existing = await redisClient.get(dedupKey);
      if (existing) {
        logger.warn('Duplicate collection request detected', {
          referenceId,
          customerAccountNumber,
        });
        return res.status(429).json({
          success: false,
          message: 'Duplicate collection request. A request with this reference ID and phone number is already in progress.',
        });
      }

      // Cache for 5 minutes — cleared automatically so a genuine retry is allowed after
      await redisClient.setex(dedupKey, 300, '1');

      logger.info('Collection rate limiter passed', {
        referenceId,
        customerAccountNumber,
      });

      next();
    } catch (error) {
      logger.error('Error in collection rate limiter', {
        error: error.message,
      });
      // Fail open — let the request through if Redis is unavailable
      next();
    }
  };
};
