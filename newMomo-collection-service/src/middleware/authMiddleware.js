import logger from '../utils/logger.js';
import jwt from 'jsonwebtoken';
import { verifyWebhookSignature, verifyApiKey, verifyBearerToken } from '../services/authService.js';

export const authenticateCallback = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const xSignature = req.headers['x-signature'];
    const xApiKey = req.headers['x-api-key'];

    let isAuthenticated = false;
    let authMethod = 'none';

    if (xSignature) {
      const webhookSecret = process.env.WEBHOOK_SECRET;
      if (!webhookSecret) {
        return res.status(401).json({ success: false, message: 'Webhook authentication not configured.' });
      }
      const rawBody = req.rawBody || JSON.stringify(req.body);
      if (verifyWebhookSignature(rawBody, xSignature, webhookSecret)) {
        isAuthenticated = true;
        authMethod = 'webhook-signature';
      } else {
        return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
      }
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      if (verifyBearerToken(token)) {
        isAuthenticated = true;
        authMethod = 'bearer-token';
      } else {
        return res.status(401).json({ success: false, message: 'Invalid or expired bearer token' });
      }
    } else if (xApiKey) {
      if (verifyApiKey(xApiKey)) {
        isAuthenticated = true;
        authMethod = 'api-key';
      } else {
        return res.status(401).json({ success: false, message: 'Invalid API key' });
      }
    } else {
      return res.status(401).json({
        success: false,
        message: 'Missing authentication. Provide X-Signature, Authorization: Bearer, or X-API-Key',
      });
    }

    req.authMethod = authMethod;
    next();
  } catch (error) {
    logger.error('Authentication middleware error', { error: error.message });
    return res.status(500).json({ success: false, message: 'Authentication error' });
  }
};

/**
 * SSE auth — accepts token from Authorization header OR ?token= query param.
 * EventSource (browser API) cannot set custom headers, so we fall back to
 * the query param for SSE connections.
 */
export const authenticateSSE = (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = (authHeader && authHeader.split(' ')[1]) || req.query.token;

    if (!token) {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.flushHeaders();
      res.write(`data: ${JSON.stringify({ error: 'Missing authorization token' })}\n\n`);
      return res.end();
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.flushHeaders();
        res.write(`data: ${JSON.stringify({ error: 'Invalid or expired token' })}\n\n`);
        return res.end();
      }
      req.user = { id: decoded.id, agentId: decoded.id, name: decoded.name, username: decoded.username };
      next();
    });
  } catch (error) {
    logger.error('Error in SSE authentication middleware', { error: error.message });
    res.end();
  }
};

export const authenticateToken = (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ success: false, message: 'Missing authorization token.' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
      if (err) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
      }

      req.user = {
        id: decoded.id,
        agentId: decoded.id,
        name: decoded.name || 'Unknown',
        username: decoded.username,
        agentCategory: decoded.agentCategory,
        userAuth: decoded.userAuth,
      };

      next();
    });
  } catch (error) {
    logger.error('Error in JWT authentication middleware', { error: error.message });
    return res.status(500).json({ success: false, message: 'Internal server error during authentication' });
  }
};
