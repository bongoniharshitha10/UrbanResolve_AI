const express = require('express');
const {
  registerUser,
  loginUser,
  verifyEmailOtp,
  resendVerificationOtp,
} = require('../controllers/authController');

const router = express.Router();

// Lightweight sliding-window rate limiter for verification endpoints
const createRateLimiter = ({ windowMs, maxRequests, message }) => {
  const hits = new Map();
  return (req, res, next) => {
    if (process.env.NODE_ENV === 'test') {
      return next();
    }
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ message });
    }
    recent.push(now);
    hits.set(key, recent);
    return next();
  };
};

const otpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many verification requests. Please wait a few minutes and try again.',
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many login attempts. Please wait a few minutes and try again.',
});

router.post('/register', otpLimiter, registerUser);
router.post('/login', loginLimiter, loginUser);
router.post('/verify-email', otpLimiter, verifyEmailOtp);
router.post('/resend-verification', otpLimiter, resendVerificationOtp);

module.exports = router;
