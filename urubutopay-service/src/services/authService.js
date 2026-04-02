import crypto from 'crypto';
import logger from '../utils/logger.js';

/**
 * Verify HMAC signature for webhook callbacks
 * This is the most secure method for validating webhook authenticity
 * 
 * @param {string} payload - The raw request body as string
 * @param {string} signature - The signature header value
 * @param {string} secret - The shared secret key
 * @returns {boolean} - True if signature is valid
 */
export const verifyWebhookSignature = (payload, signature, secret) => {
  try {
    if (!signature || !secret) {
      logger.warn('Missing signature or secret for webhook verification');
      return false;
    }

    // Create HMAC SHA256 hash of the payload using the secret
    const computedSignature = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    // Compare signatures using timing-safe comparison
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(computedSignature)
    );
  } catch (error) {
    logger.error('Error verifying webhook signature', {
      error: error.message,
    });
    return false;
  }
};

/**
 * Verify API Key authentication
 * Simple token-based authentication for API calls
 * 
 * @param {string} apiKey - The API key from request header
 * @returns {boolean} - True if API key is valid
 */
export const verifyApiKey = (apiKey) => {
  try {
    if (!apiKey) {
      return false;
    }

    // Get valid API keys from environment
    const validApiKeys = (process.env.VALID_API_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);
    
    if (validApiKeys.length === 0) {
      logger.warn('No valid API keys configured in environment');
      return false;
    }

    return validApiKeys.includes(apiKey);
  } catch (error) {
    logger.error('Error verifying API key', {
      error: error.message,
    });
    return false;
  }
};

/**
 * Verify Bearer Token authentication
 * Standard OAuth-style token authentication
 * 
 * @param {string} token - The bearer token from Authorization header
 * @returns {boolean} - True if token is valid
 */
export const verifyBearerToken = (token) => {
  try {
    if (!token) {
      return false;
    }

    // Get valid bearer tokens from environment
    const validTokens = (process.env.VALID_BEARER_TOKENS || '').split(',').map(t => t.trim()).filter(Boolean);
    
    if (validTokens.length === 0) {
      logger.warn('No valid bearer tokens configured in environment');
      return false;
    }

    return validTokens.includes(token);
  } catch (error) {
    logger.error('Error verifying bearer token', {
      error: error.message,
    });
    return false;
  }
};

/**
 * Generate a test webhook signature for documentation/testing
 * Used to show clients how to sign their requests
 * 
 * @param {string} payload - The payload to sign
 * @param {string} secret - The shared secret key
 * @returns {string} - The HMAC SHA256 signature in hex format
 */
export const generateWebhookSignature = (payload, secret) => {
  return crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
};
