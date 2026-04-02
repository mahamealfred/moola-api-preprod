import logger from '../utils/logger.js';
import jwt from 'jsonwebtoken';
import {
  verifyWebhookSignature,
  verifyApiKey,
  verifyBearerToken,
} from '../services/authService.js';

/**
 * Middleware to authenticate callback requests
 * Supports three authentication methods (in order of preference):
 * 1. HMAC Signature (most secure for webhooks)
 * 2. Bearer Token (OAuth-style)
 * 3. API Key (simple token)
 */
export const authenticateCallback = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const xSignature = req.headers['x-signature'];
    const xApiKey = req.headers['x-api-key'];
    
    let isAuthenticated = false;
    let authMethod = 'none';

    // Method 1: Verify HMAC Signature (Recommended for webhooks)
    if (xSignature) {
      const webhookSecret = process.env.WEBHOOK_SECRET;
      
      if (!webhookSecret) {
        logger.warn('WEBHOOK_SECRET not configured');
        return res.status(401).json({
          success: false,
          message: 'Webhook authentication not configured. Contact administrator.',
        });
      }

      // Get raw body for signature verification
      const rawBody = req.rawBody || JSON.stringify(req.body);
      
      if (verifyWebhookSignature(rawBody, xSignature, webhookSecret)) {
        isAuthenticated = true;
        authMethod = 'webhook-signature';
        logger.info('Webhook authenticated via HMAC signature');
      } else {
        logger.warn('Invalid webhook signature', {
          ip: req.ip,
        });
        return res.status(401).json({
          success: false,
          message: 'Invalid webhook signature',
        });
      }
    }

    // Method 2: Verify Bearer Token
    else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      
      if (verifyBearerToken(token)) {
        isAuthenticated = true;
        authMethod = 'bearer-token';
        logger.info('Request authenticated via bearer token');
      } else {
        logger.warn('Invalid bearer token', {
          ip: req.ip,
        });
        return res.status(401).json({
          success: false,
          message: 'Invalid or expired bearer token',
        });
      }
    }

    // Method 3: Verify API Key
    else if (xApiKey) {
      if (verifyApiKey(xApiKey)) {
        isAuthenticated = true;
        authMethod = 'api-key';
        logger.info('Request authenticated via API key');
      } else {
        logger.warn('Invalid API key', {
          ip: req.ip,
        });
        return res.status(401).json({
          success: false,
          message: 'Invalid API key',
        });
      }
    }

    // No authentication method provided
    else {
      logger.warn('Missing authentication credentials', {
        ip: req.ip,
        path: req.path,
      });
      return res.status(401).json({
        success: false,
        message: 'Missing authentication. Provide one of: X-Signature, Authorization: Bearer, or X-API-Key header',
      });
    }

    // Attach auth info to request for logging
    req.authMethod = authMethod;
    
    next();
  } catch (error) {
    logger.error('Authentication middleware error', {
      error: error.message,
      stack: error.stack,
    });

    return res.status(500).json({
      success: false,
      message: 'Authentication error',
    });
  }
};

/**
 * Optional: Lighter authentication for non-critical callback endpoints
 * Only validates that some authentication is provided
 */
export const requireAuth = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const xSignature = req.headers['x-signature'];
    const xApiKey = req.headers['x-api-key'];

    if (!xSignature && !authHeader && !xApiKey) {
      logger.warn('Missing authentication credentials', {
        ip: req.ip,
        path: req.path,
      });
      
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
      });
    }

    next();
  } catch (error) {
    logger.error('Auth requirement check error', {
      error: error.message,
    });

    return res.status(500).json({
      success: false,
      message: 'Authentication error',
    });
  }
};

/**
 * Middleware to authenticate JWT token and extract agent information
 * Attaches decoded user/agent info to req.user
 * Use this for money collection and other authenticated endpoints
 */
export const authenticateToken = (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      logger.warn('Missing JWT authorization token', {
        ip: req.ip,
        path: req.path,
      });

      return res.status(401).json({
        success: false,
        message: 'Missing authorization token. Please log in again.',
      });
    }

    // Verify and decode JWT token
    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        logger.warn('Invalid or expired JWT token', {
          error: err.message,
          ip: req.ip,
          path: req.path,
        });

        return res.status(401).json({
          success: false,
          message: 'Invalid or expired token. Please log in again.',
        });
      }

      // Attach decoded information to request object
      req.user = {
        id: decoded.id,
        agentId: decoded.id, // Using id as agentId
        name: decoded.name || 'Unknown',
        username: decoded.username,
        agentCategory: decoded.agentCategory,
        userAuth: decoded.userAuth,
      };

      logger.info('JWT token authenticated successfully', {
        agentId: req.user.agentId,
        username: req.user.username,
        path: req.path,
      });

      next();
    });
  } catch (error) {
    logger.error('Error in JWT authentication middleware', {
      error: error.message,
      stack: error.stack,
    });

    return res.status(500).json({
      success: false,
      message: 'Internal server error during authentication',
    });
  }
};
