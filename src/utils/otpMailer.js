const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { createHttpError } = require('./validators');

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch (_) {
  nodemailer = null;
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 999999));
}

async function sendOtpEmail(toEmail, code, purpose) {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user || 'noreply@teamsync.local';

  if (!nodemailer || !host || !user || !pass) {
    return { sent: false, devOtp: code };
  }

  const transporter = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
  });

  await transporter.sendMail({
    from,
    to: toEmail,
    subject: `TeamSync Verification Code (${purpose.toUpperCase()})`,
    text: `Your TeamSync verification code is ${code}. It expires in 10 minutes.`,
    html: `<p>Your TeamSync verification code is <strong>${code}</strong>. It expires in 10 minutes.</p>`,
  });

  return { sent: true, devOtp: process.env.NODE_ENV === 'production' ? undefined : code };
}

async function createAndDispatchOtp(email, purpose) {
  const normalizedEmail = email.trim().toLowerCase();
  const code = generateSixDigitOtp();
  const otpHash = await bcrypt.hash(code, 8);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await pool.query(
    `INSERT INTO otp_verifications (email, purpose, otp_hash, expires_at)
     VALUES (?, ?, ?, ?)`,
    [normalizedEmail, purpose, otpHash, expiresAt]
  );

  const mailResult = await sendOtpEmail(normalizedEmail, code, purpose);
  return {
    expires_in_seconds: 600,
    ...(mailResult.devOtp ? { dev_otp: mailResult.devOtp } : {}),
  };
}

async function consumeOtp(email, purpose, code) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!code || !/^\d{6}$/.test(String(code).trim())) {
    throw createHttpError(400, 'A valid 6-digit OTP code is required');
  }

  const [rows] = await pool.query(
    `SELECT id, otp_hash, attempts, expires_at, verified_at
     FROM otp_verifications
     WHERE email = ? AND purpose = ? AND verified_at IS NULL
     ORDER BY id DESC
     LIMIT 1`,
    [normalizedEmail, purpose]
  );

  if (!rows.length) {
    throw createHttpError(400, 'No active OTP found. Please request a new code.');
  }

  const record = rows[0];
  if (new Date(record.expires_at) < new Date()) {
    throw createHttpError(400, 'OTP has expired. Please request a new code.');
  }
  if (record.attempts >= 5) {
    throw createHttpError(429, 'Too many invalid OTP attempts. Please request a new code.');
  }

  const matches = await bcrypt.compare(String(code).trim(), record.otp_hash);
  if (!matches) {
    await pool.query(
      'UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = ?',
      [record.id]
    );
    throw createHttpError(400, 'Invalid OTP code');
  }

  await pool.query(
    'UPDATE otp_verifications SET verified_at = NOW() WHERE id = ?',
    [record.id]
  );
  return true;
}

module.exports = {
  createAndDispatchOtp,
  consumeOtp,
};
