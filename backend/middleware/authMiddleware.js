const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');

/**
 * Authentication middleware to protect routes.
 * Validates the JWT from the Authorization header (Bearer token),
 * verifies the account is still active when DB is connected,
 * and attaches the decoded payload to req.user.
 */
const protect = async (req, res, next) => {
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

    // Enforce deactivated-account revocation on live DB connections
    if (mongoose.connection && mongoose.connection.readyState === 1 && decoded && decoded.userId) {
      const dbUser = await User.findById(decoded.userId).select('isActive role');
      if (!dbUser || dbUser.isActive === false) {
        return res.status(403).json({
          message: 'Account has been deactivated or is no longer active',
        });
      }
      decoded.role = dbUser.role;
    }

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
