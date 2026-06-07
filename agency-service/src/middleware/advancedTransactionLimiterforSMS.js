import rateLimit from "express-rate-limit";

// Custom rate limiter for SMS endpoints
export function advancedTransactionLimiterforSMS() {
  return rateLimit({
    windowMs: 2 * 60 * 1000, // 2 minutes window
    max: 1, // only 1 SMS per window per phone number
    message: {
      success: false,
      error: "Only one SMS allowed per phone number every 2 minutes."
    },
    keyGenerator: (req) => {
      // Use phone number as the key for rate limiting
      // Try to extract phone number from common fields
      const phone = req.body?.phone || req.body?.phoneNumber || req.body?.msisdn;
      if (!phone) {
        // Fallback to IP if phone number is not provided
        return req.ip;
      }
      return phone;
    },
    skip: (req) => {
      // Optionally, skip rate limiting for certain users/roles
      return false;
    }
  });
}
