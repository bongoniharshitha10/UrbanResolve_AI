const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const emailService = require('../services/emailService');

const OTP_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const generateNumericOtp = () => String(crypto.randomInt(100000, 1000000));

const hashOtp = (otp) =>
  crypto.createHash('sha256').update(String(otp).trim()).digest('hex');

const verifyOtpHash = (otp, storedHash) => {
  if (typeof otp !== 'string' || typeof storedHash !== 'string' || !storedHash) {
    return false;
  }
  const candidate = Buffer.from(hashOtp(otp), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidate, expected);
};

/**
 * Register a new user
 */
const registerUser = async (req, res) => {
  try {
    let { name, email, password, role, phone } = req.body;

    // Validate required fields
    if (!name || !email || password === undefined || password === null) {
      return res.status(400).json({
        message: 'Please provide all required fields: name, email, and password',
      });
    }

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        message: 'Name, email, and password must be valid strings',
      });
    }

    if (phone !== undefined && phone !== null && typeof phone !== 'string') {
      return res.status(400).json({
        message: 'Phone number must be a valid string',
      });
    }

    // Format & trim inputs
    name = name.trim();
    email = email.trim().toLowerCase();
    phone = typeof phone === 'string' ? phone.trim() : phone;

    if (!name || !email || !password) {
      return res.status(400).json({
        message: 'Name, email, and password cannot be empty',
      });
    }

    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({
        message: 'Please provide a valid email address',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        message: 'Password must be at least 6 characters long',
      });
    }

    // Restrict public registration strictly to citizen role
    if (role && role !== 'citizen') {
      return res.status(400).json({
        message: 'Public registration is restricted to citizen accounts only. Privileged accounts must be provisioned administratively.',
      });
    }

    role = 'citizen';

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.isEmailVerified === false) {
        return res.status(409).json({
          message:
            'An account with this email is already registered and awaiting email verification. Please verify your email or request a new code.',
          requiresVerification: true,
          email: existingUser.email,
        });
      }
      return res.status(409).json({
        message: 'User with this email already exists',
      });
    }

    const otp = generateNumericOtp();
    const now = Date.now();
    const expiresAt = new Date(now + OTP_EXPIRY_MINUTES * 60 * 1000);
    const resendAfter = new Date(now + RESEND_COOLDOWN_SECONDS * 1000);

    // Create new unverified citizen user (password is hashed by User pre-save hook)
    const user = new User({
      name,
      email,
      password,
      role,
      phone,
      isEmailVerified: false,
      emailVerificationOtpHash: hashOtp(otp),
      emailVerificationExpiresAt: expiresAt,
      emailVerificationAttempts: 0,
      emailVerificationResendAfter: resendAfter,
    });

    await user.save();

    try {
      await emailService.sendVerificationOtpEmail({
        to: user.email,
        name: user.name,
        otp,
        expiresInMinutes: OTP_EXPIRY_MINUTES,
      });
    } catch (emailErr) {
      // Roll back unverified record if verification email could not be delivered
      if (typeof User.deleteOne === 'function' && user._id) {
        await User.deleteOne({ _id: user._id }).catch(() => {});
      }
      const status = emailErr.code === 'EMAIL_NOT_CONFIGURED' ? 503 : 502;
      return res.status(status).json({
        message: emailErr.message || 'Failed to send verification email. Please try again later.',
      });
    }

    return res.status(201).json({
      message: 'Verification code sent to your email. Please enter it to complete registration.',
      requiresVerification: true,
      email: user.email,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred during registration',
    });
  }
};

/**
 * Authenticate and log in a user
 */
const loginUser = async (req, res) => {
  try {
    let { email, password } = req.body;

    // Validate required fields and prevent NoSQL operator injection
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        message: 'Please provide valid email and password strings',
      });
    }

    email = email.trim().toLowerCase();

    // Find user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    // Compare password using instance method
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    // Block deactivated accounts from signing in
    if (user.isActive === false) {
      return res.status(403).json({
        message: 'Your account has been deactivated. Please contact an administrator.',
      });
    }

    // Enforce email verification for newly registered citizen accounts
    if (user.role === 'citizen' && user.isEmailVerified === false) {
      return res.status(403).json({
        message: 'Email not verified. Please verify your email address before signing in.',
        requiresVerification: true,
        email: user.email,
      });
    }

    // Verify JWT_SECRET is configured
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      return res.status(500).json({
        message: 'Server configuration error',
      });
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        userId: user._id,
        role: user.role,
      },
      jwtSecret,
      {
        expiresIn: '1d',
      }
    );

    // Return token and safe user information
    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        isEmailVerified: user.isEmailVerified !== false,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred during login',
    });
  }
};

/**
 * Verify a citizen's email using the 6-digit OTP sent during registration.
 * Does NOT auto-login; user must sign in after verification.
 */
const verifyEmailOtp = async (req, res) => {
  try {
    const rawEmail = req.body?.email;
    const rawOtp = req.body?.otp;

    if (typeof rawEmail !== 'string' || !rawEmail.trim() || typeof rawOtp !== 'string' || !rawOtp.trim()) {
      return res.status(400).json({
        message: 'Please provide both email and verification code',
      });
    }

    const email = rawEmail.trim().toLowerCase();
    const otp = rawOtp.trim();

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({
        message: 'Invalid email or verification code',
      });
    }

    if (user.isEmailVerified !== false) {
      return res.status(400).json({
        message: 'Email is already verified. Please sign in.',
      });
    }

    if (!user.emailVerificationOtpHash || !user.emailVerificationExpiresAt) {
      return res.status(400).json({
        message: 'No active verification code found. Please request a new code.',
      });
    }

    if ((user.emailVerificationAttempts || 0) >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({
        message: 'Too many invalid verification attempts. Please request a new verification code.',
      });
    }

    if (new Date(user.emailVerificationExpiresAt).getTime() < Date.now()) {
      return res.status(400).json({
        message: 'Verification code has expired. Please request a new code.',
      });
    }

    const isValid = verifyOtpHash(otp, user.emailVerificationOtpHash);
    if (!isValid) {
      user.emailVerificationAttempts = (user.emailVerificationAttempts || 0) + 1;
      await user.save();
      return res.status(400).json({
        message: 'Invalid verification code. Please check your email and try again.',
      });
    }

    user.isEmailVerified = true;
    user.emailVerificationOtpHash = undefined;
    user.emailVerificationExpiresAt = undefined;
    user.emailVerificationAttempts = 0;
    user.emailVerificationResendAfter = undefined;
    await user.save();

    return res.status(200).json({
      message: 'Registration successful. Your email has been verified. Please sign in.',
      verified: true,
      email: user.email,
    });
  } catch {
    return res.status(500).json({
      message: 'An error occurred during email verification',
    });
  }
};

/**
 * Resend an email verification OTP with a 60-second cooldown.
 */
const resendVerificationOtp = async (req, res) => {
  try {
    const rawEmail = req.body?.email;
    if (typeof rawEmail !== 'string' || !rawEmail.trim()) {
      return res.status(400).json({
        message: 'Please provide a valid email address',
      });
    }

    const email = rawEmail.trim().toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({
        message: 'No pending registration found for this email address',
      });
    }

    if (user.isEmailVerified !== false) {
      return res.status(400).json({
        message: 'This email address is already verified. Please sign in.',
      });
    }

    const now = Date.now();
    if (user.emailVerificationResendAfter) {
      const retryMs = new Date(user.emailVerificationResendAfter).getTime() - now;
      if (retryMs > 0) {
        const retryAfterSeconds = Math.ceil(retryMs / 1000);
        return res.status(429).json({
          message: `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          retryAfterSeconds,
        });
      }
    }

    const otp = generateNumericOtp();
    const expiresAt = new Date(now + OTP_EXPIRY_MINUTES * 60 * 1000);
    const resendAfter = new Date(now + RESEND_COOLDOWN_SECONDS * 1000);

    await emailService.sendVerificationOtpEmail({
      to: user.email,
      name: user.name,
      otp,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });

    user.emailVerificationOtpHash = hashOtp(otp);
    user.emailVerificationExpiresAt = expiresAt;
    user.emailVerificationAttempts = 0;
    user.emailVerificationResendAfter = resendAfter;
    await user.save();

    return res.status(200).json({
      message: 'A new verification code has been sent to your email.',
      email: user.email,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    });
  } catch (emailErr) {
    if (emailErr && (emailErr.code === 'EMAIL_NOT_CONFIGURED' || emailErr.code === 'EMAIL_DELIVERY_FAILED')) {
      const status = emailErr.code === 'EMAIL_NOT_CONFIGURED' ? 503 : 502;
      return res.status(status).json({
        message: emailErr.message,
      });
    }
    return res.status(500).json({
      message: 'An error occurred while resending the verification code',
    });
  }
};

module.exports = {
  registerUser,
  loginUser,
  verifyEmailOtp,
  resendVerificationOtp,
};
