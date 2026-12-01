const jwt = require('jsonwebtoken');
const User = require('../models/User');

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
      return res.status(409).json({
        message: 'User with this email already exists',
      });
    }

    // Create new user (password is automatically hashed by User model pre-save hook)
    const user = new User({
      name,
      email,
      password,
      role,
      phone,
    });

    await user.save();

    // Return safe user information
    return res.status(201).json({
      message: 'User registered successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        createdAt: user.createdAt,
      },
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

    // Validate required fields
    if (!email || !password) {
      return res.status(400).json({
        message: 'Please provide both email and password',
      });
    }

    email = typeof email === 'string' ? email.trim().toLowerCase() : email;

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
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: 'An error occurred during login',
    });
  }
};

module.exports = {
  registerUser,
  loginUser,
};
