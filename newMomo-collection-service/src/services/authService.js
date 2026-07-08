import crypto from 'crypto';
import logger from '../utils/logger.js';

export const verifyWebhookSignature = (payload, signature, secret) => {
  try {
    if (!signature || !secret) return false;
    const computed = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(computed));
  } catch (error) {
    logger.error('Error verifying webhook signature', { error: error.message });
    return false;
  }
};

export const verifyApiKey = (apiKey) => {
  if (!apiKey) return false;
  const validKeys = (process.env.VALID_API_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);
  return validKeys.includes(apiKey);
};

export const verifyBearerToken = (token) => {
  if (!token) return false;
  const validTokens = (process.env.VALID_BEARER_TOKENS || '').split(',').map(t => t.trim()).filter(Boolean);
  return validTokens.includes(token);
};

export const generateWebhookSignature = (payload, secret) => {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
};
