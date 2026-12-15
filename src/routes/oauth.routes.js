const express = require('express');
const { pool } = require('../config/db');
const { createHttpError } = require('../utils/validators');
const { signToken, getSafeUserById, getSystemSettingsMap } = require('../services/auth.service');

const router = express.Router();

function getFrontendRedirectUrl(token) {
  const base = (process.env.FRONTEND_URL || 'https://teamstask-frontend.vercel.app').replace(/\/+$/, '');
  return `${base}/#token=${encodeURIComponent(token)}`;
}

async function upsertOAuthUser({ provider, providerUserId, email, fullName, avatarUrl }) {
  const settings = await getSystemSettingsMap();
  if (provider === 'google' && settings.allow_google_oauth === 'false') {
    throw createHttpError(403, 'Google sign-in is disabled by the administrator');
  }
  if (provider === 'github' && settings.allow_github_oauth === 'false') {
    throw createHttpError(403, 'GitHub sign-in is disabled by the administrator');
  }

  const [existingLinks] = await pool.query(
    'SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ? LIMIT 1',
    [provider, String(providerUserId)]
  );

  let userId;
  if (existingLinks.length > 0) {
    userId = existingLinks[0].user_id;
  } else {
    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
    if (normalizedEmail) {
      const [existingUsers] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
      if (existingUsers.length > 0) {
        userId = existingUsers[0].id;
      }
    }

    if (!userId) {
      if (settings.allow_public_signup === 'false') {
        throw createHttpError(403, 'New account registration is disabled by the administrator');
      }
      const fallbackEmail = normalizedEmail || `${provider}_${providerUserId}@oauth.teamsync.local`;
      const [insertRes] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, avatar_url, role, is_verified, is_active)
         VALUES (?, ?, NULL, ?, 'user', 1, 1)`,
        [(fullName || `${provider} User`).trim(), fallbackEmail, avatarUrl || null]
      );
      userId = insertRes.insertId;
    }

    await pool.query(
      `INSERT INTO oauth_accounts (user_id, provider, provider_user_id, provider_email)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE provider_email = VALUES(provider_email)`,
      [userId, provider, String(providerUserId), normalizedEmail]
    );
  }

  await pool.query('UPDATE users SET is_verified = 1 WHERE id = ?', [userId]);
  const user = await getSafeUserById(userId);
  if (!user || !user.is_active) {
    throw createHttpError(403, 'Account is inactive');
  }

  return { user, token: signToken(user.id, user.role) };
}

router.get('/auth/google', (req, res, next) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const callbackUrl = process.env.GOOGLE_CALLBACK_URL || 'https://teamstask-backend.onrender.com/api/v1/auth/google/callback';
      if (!clientId) {
        throw createHttpError(500, 'GOOGLE_CLIENT_ID is not configured');
      }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'online',
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  } catch (err) {
    next(err);
  }
});

router.get('/auth/google/callback', async (req, res, next) => {
  try {
    const { code } = req.query;
    if (!code) throw createHttpError(400, 'Missing Google authorization code');

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: process.env.GOOGLE_CALLBACK_URL || 'https://teamstask-backend.onrender.com/api/v1/auth/google/callback',
        grant_type: 'authorization_code',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      throw createHttpError(401, 'Failed to exchange Google authorization code');
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await profileRes.json();

    const { token } = await upsertOAuthUser({
      provider: 'google',
      providerUserId: profile.id,
      email: profile.email,
      fullName: profile.name,
      avatarUrl: profile.picture,
    });

    res.redirect(getFrontendRedirectUrl(token));
  } catch (err) {
    next(err);
  }
});

router.get('/auth/github', (req, res, next) => {
  try {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const callbackUrl = process.env.GITHUB_CALLBACK_URL || 'https://teamstask-backend.onrender.com/api/v1/auth/github/callback';
      if (!clientId) {
        throw createHttpError(500, 'GITHUB_CLIENT_ID is not configured');
      }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: 'read:user user:email',
    });
    res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
  } catch (err) {
    next(err);
  }
});

router.get('/auth/github/callback', async (req, res, next) => {
  try {
    const { code } = req.query;
    if (!code) throw createHttpError(400, 'Missing GitHub authorization code');

    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        redirect_uri: process.env.GITHUB_CALLBACK_URL || 'https://teamstask-backend.onrender.com/api/v1/auth/github/callback',
        code: String(code),
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      throw createHttpError(401, 'Failed to exchange GitHub authorization code');
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'User-Agent': 'TeamSync-App',
      },
    });
    const ghUser = await userRes.json();

    let primaryEmail = ghUser.email;
    if (!primaryEmail) {
      const emailsRes = await fetch('https://api.github.com/user/emails', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'User-Agent': 'TeamSync-App',
        },
      });
      const emails = await emailsRes.json();
      if (Array.isArray(emails)) {
        const primary = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified) || emails[0];
        if (primary) primaryEmail = primary.email;
      }
    }

    const { token } = await upsertOAuthUser({
      provider: 'github',
      providerUserId: ghUser.id,
      email: primaryEmail,
      fullName: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url,
    });

    res.redirect(getFrontendRedirectUrl(token));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
