const jwt = require('jsonwebtoken');

/**
 * Authentication middleware to protect routes.
 * Validates the JWT from the Authorization header (Bearer token)
 * and attaches the decoded payload to req.user.
 */
const protect = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({
      message: 'Not authorized, authorization header missing',
    });
  }

  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Not authorized, invalid token scheme (expected Bearer token)',
    });
  }

  const token = authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      message: 'Not authorized, token missing',
    });
  }

  try {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      return res.status(500).json({
        message: 'Server configuration error',
      });
    }

    const decoded = jwt.verify(token, jwtSecret);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({
      message: 'Not authorized, token invalid or expired',
    });
  }
};

module.exports = {
  protect,
};
