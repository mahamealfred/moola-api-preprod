import logger from '../utils/logger.js';

/**
 * Middleware to capture raw request body before parsing
 * Required for HMAC signature verification
 */
export const captureRawBody = (req, res, next) => {
  let data = '';

  req.on('data', (chunk) => {
    data += chunk;
  });

  req.on('end', () => {
    req.rawBody = data;
    next();
  });

  req.on('error', (error) => {
    logger.error('Error capturing raw body', {
      error: error.message,
    });
    next();
  });
};

/**
 * Alternative: Capture raw body for JSON parser
 * More efficient approach using Express middleware chain
 */
export const captureRawBodyJson = express.json({
  verify: (req, res, buf, encoding) => {
    req.rawBody = buf.toString(encoding || 'utf8');
  },
});
