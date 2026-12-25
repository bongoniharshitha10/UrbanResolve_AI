const nodemailer = require('nodemailer');

const getSmtpConfig = () => {
  const host = typeof process.env.SMTP_HOST === 'string' ? process.env.SMTP_HOST.trim() : '';
  const portRaw = process.env.SMTP_PORT;
  const port = portRaw ? Number(portRaw) : 587;
  const user = typeof process.env.SMTP_USER === 'string' ? process.env.SMTP_USER.trim() : '';
  const pass = typeof process.env.SMTP_PASS === 'string' ? process.env.SMTP_PASS : '';
  const from =
    typeof process.env.SMTP_FROM === 'string' && process.env.SMTP_FROM.trim()
      ? process.env.SMTP_FROM.trim()
      : user;
  const secure =
    process.env.SMTP_SECURE === 'true' || port === 465;

  return { host, port, user, pass, from, secure };
};

const isEmailConfigured = () => {
  const cfg = getSmtpConfig();
  return Boolean(cfg.host && Number.isFinite(cfg.port) && cfg.user && cfg.pass && cfg.from);
};

const createTransporter = () => {
  const cfg = getSmtpConfig();
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
};

/**
 * Send a 6-digit email verification OTP to a newly registering citizen.
 * Throws an error with `.code` = 'EMAIL_NOT_CONFIGURED' or 'EMAIL_DELIVERY_FAILED'
 * if SMTP is unconfigured or delivery fails.
 */
const sendVerificationOtpEmail = async (
  { to, name, otp, expiresInMinutes = 10 },
  options = {}
) => {
  const transporter = options.transporter;
  if (!transporter && !isEmailConfigured()) {
    const err = new Error(
      'Email verification service is not configured on the server. Please contact the administrator.'
    );
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const cfg = getSmtpConfig();
  const activeTransport = transporter || createTransporter();
  const fromAddress = options.from || cfg.from || 'no-reply@urbanresolve.local';
  const safeName = typeof name === 'string' && name.trim() ? name.trim() : 'Citizen';

  try {
    await activeTransport.sendMail({
      from: fromAddress,
      to,
      subject: 'UrbanResolve AI — Verify Your Email Address',
      text: [
        `Hello ${safeName},`,
        '',
        'Thank you for registering with UrbanResolve AI.',
        `Your email verification code is: ${otp}`,
        '',
        `This code will expire in ${expiresInMinutes} minutes.`,
        'If you did not request this registration, please ignore this email.',
      ].join('\n'),
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #0F172A;">
          <h2 style="color: #0D9488; margin-bottom: 12px;">UrbanResolve AI Email Verification</h2>
          <p>Hello ${safeName.replace(/[<>&"]/g, '')},</p>
          <p>Thank you for registering with <strong>UrbanResolve AI</strong>. Use the verification code below to confirm your email address:</p>
          <div style="margin: 20px 0; padding: 14px 20px; background: #F0FDFA; border: 1px solid #99F6E4; border-radius: 8px; text-align: center;">
            <span style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #0F766E;">${otp}</span>
          </div>
          <p style="font-size: 13px; color: #475569;">This code expires in ${expiresInMinutes} minutes. Do not share this code with anyone.</p>
        </div>
      `,
    });
  } catch (sendErr) {
    const err = new Error('Failed to send verification email. Please verify your email address and try again.');
    err.code = 'EMAIL_DELIVERY_FAILED';
    err.cause = sendErr;
    throw err;
  }
};

module.exports = {
  getSmtpConfig,
  isEmailConfigured,
  sendVerificationOtpEmail,
};
