import dotenv from 'dotenv';
dotenv.config();

export const validateApiKey = (req, res, next) => {
  const header = req.headers['authorization'] || req.headers['x-api-key'];
  const expected = process.env.URUBUTOPAY_API_KEY;
  if (!expected) return res.status(500).json({ success: false, message: 'Server not configured with UrubutoPay API key' });
  if (!header) return res.status(401).json({ success: false, message: 'Missing API key' });
  // Accept `upg:<key>` or raw key
  const provided = header.startsWith('upg:') ? header.slice(4) : header;
  if (provided !== expected) return res.status(403).json({ success: false, message: 'Invalid API key' });
  return next();
};

export default { validateApiKey };
