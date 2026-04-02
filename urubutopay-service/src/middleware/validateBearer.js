import jwt from 'jsonwebtoken';

export const validateBearer = (req, res, next) => {
  const header = req.headers.authorization || '';
  if (!header) return res.status(401).json({ timestamp: new Date().toISOString().replace('T',' ').split('.')[0], status: 401, message: 'Missing Authorization header' });
  const token = String(header).replace(/^Bearer\s+/i, '').trim();
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ timestamp: new Date().toISOString().replace('T',' ').split('.')[0], status: 401, message: 'Invalid or expired token' });
  }
};

export default { validateBearer };
