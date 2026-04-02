// middleware/collectionRateLimiter.js
import Redis from "ioredis";
import logger from "../utils/logger.js";

const redisClient = new Redis(process.env.REDIS_URL);

/**
 * Advanced collection limiter with agent-based and customer-based protection
 * Prevents duplicate money collection requests within time windows
 */
export const collectionRateLimiter = () => {
  return async (req, res, next) => {
    // Only apply to collection initiation endpoint
    if (!req.path.includes('/initiate')) {
      return next();
    }

    try {
      const { provider, customerAccountNumber, amount, currencyCode, referenceId } = req.body;
      const agentId = req.user?.agentId || req.user?.id || 'anonymous';
      const userIp = req.ip;
      
      // Create unique keys for different types of duplicate detection
      const exactCollectionKey = `exact_collection:${agentId}:${provider}:${customerAccountNumber}:${amount}:${currencyCode}:${referenceId}`;
      const similarCollectionKey = `similar_collection:${agentId}:${provider}:${customerAccountNumber}:${Math.round(amount)}`;
      const customerRecentKey = `customer_collection:${customerAccountNumber}:${provider}`;
      const referenceIdKey = `reference_id:${referenceId}`;
      const agentRecentKey = `agent_recent:${agentId}`;
      const ipRecentKey = `ip_collection:${userIp}`;
      
      // Check if referenceId is already used
      const referenceIdMatch = await redisClient.get(referenceIdKey);
      if (referenceIdMatch) {
        logger.warn('Duplicate referenceId detected', {
          referenceId,
          agentId,
        });
        return res.status(429).json({
          success: false,
          message: "Duplicate referenceId. This reference has already been used for a collection request"
        });
      }
      
      // Check exact collection match (same agent, same provider, same customer, same amount)
      const exactMatch = await redisClient.get(exactCollectionKey);
      if (exactMatch) {
        logger.warn('Exact duplicate collection request detected', {
          agentId,
          provider,
          customerAccountNumber,
          amount,
          referenceId,
        });
        return res.status(429).json({
          success: false,
          message: "Duplicate collection request. You cannot perform the same collection within a 3 minute window"
        });
      }
      
      // Check for recent collections from same customer (prevent multiple agents collecting from same customer)
      const customerMatch = await redisClient.get(customerRecentKey);
      if (customerMatch) {
        const customerData = JSON.parse(customerMatch);
        const timeDiff = (Date.now() - new Date(customerData.timestamp).getTime()) / 1000 / 60;
        
        if (timeDiff < 2) { // 2 minutes
          logger.warn('Recent collection detected for same customer', {
            customerAccountNumber,
            provider,
            previousAgentId: customerData.agentId,
            currentAgentId: agentId,
          });
          return res.status(429).json({
            success: false,
            message: "A collection from this customer is already in progress. Please wait 2 minutes before retrying"
          });
        }
      }
      
      // Check for similar collections (same agent, same provider, same customer, similar amount)
      const similarMatch = await redisClient.get(similarCollectionKey);
      if (similarMatch) {
        const similarData = JSON.parse(similarMatch);
        const timeDiff = (Date.now() - new Date(similarData.timestamp).getTime()) / 1000 / 60;
        
        if (timeDiff < 5) { // 5 minutes
          logger.warn('Similar collection request detected', {
            agentId,
            provider,
            customerAccountNumber,
            previousAmount: similarData.amount,
            currentAmount: amount,
          });
          return res.status(429).json({
            success: false,
            message: "Similar collection request detected. Please wait 5 minutes before initiating a similar collection"
          });
        }
      }
      
      // Check IP-based rate limiting (max 10 collections per IP per 10 minutes)
      const ipCount = await redisClient.get(ipRecentKey);
      if (ipCount && parseInt(ipCount) >= 10) {
        logger.warn('IP-based rate limit exceeded', {
          userIp,
          count: ipCount,
        });
        return res.status(429).json({
          success: false,
          message: "Too many collection requests from this IP address. Please try again in 10 minutes"
        });
      }
      
      // Store collection data
      const collectionData = {
        timestamp: new Date().toISOString(),
        agentId,
        userIp,
        provider,
        customerAccountNumber,
        amount,
        currencyCode,
        referenceId,
      };
      
      // Store referenceId (24 hours to prevent reuse)
      await redisClient.setex(referenceIdKey, 86400, JSON.stringify(collectionData));
      
      // Store exact collection (3 minutes)
      await redisClient.setex(exactCollectionKey, 180, JSON.stringify(collectionData));
      
      // Store similar collection (5 minutes)
      await redisClient.setex(similarCollectionKey, 300, JSON.stringify(collectionData));
      
      // Store customer recent collection (2 minutes)
      await redisClient.setex(customerRecentKey, 120, JSON.stringify(collectionData));
      
      // Track agent's recent collections
      await redisClient.lpush(agentRecentKey, exactCollectionKey);
      await redisClient.ltrim(agentRecentKey, 0, 9); // Keep last 10 collections
      await redisClient.expire(agentRecentKey, 600); // 10 minutes
      
      // Track IP's collection count
      await redisClient.incr(ipRecentKey);
      await redisClient.expire(ipRecentKey, 600); // 10 minutes
      
      logger.info('Collection rate limiter passed', {
        agentId,
        provider,
        customerAccountNumber,
        amount,
        referenceId,
      });
      
      next();
    } catch (error) {
      logger.error('Error in collection rate limiter', {
        error: error.message,
        stack: error.stack,
      });
      
      // If rate limiter fails, allow request to proceed (fail open)
      next();
    }
  };
};
