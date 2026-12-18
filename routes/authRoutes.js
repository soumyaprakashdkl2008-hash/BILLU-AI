import express from 'express';
import { z } from 'zod';
import {
  clearSessionCookie,
  hashPassword,
  resolveUser,
  setSessionCookie,
  signAuthToken,
  verifyPassword,
} from '../auth.js';
import {
  countRegisteredUsers,
  createUser,
  getUserByEmail,
  updateUserName,
} from '../db/database.js';
import { logEvent } from '../logger.js';
import { loadProfile, saveProfile, updateProfileField } from '../memory.js';
import {
  getSupabaseOAuthUrl,
  getSupabaseProviderStatus,
  getSupabaseUser,
  isSupabaseEnabled,
  loadProfileFromSupabase,
  supabaseSignIn,
  supabaseSignUp,
  syncProfileToSupabase,
} from '../supabase.js';

const router = express.Router();

const OAUTH_PROVIDERS = {
  google: { label: 'Google', configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
  facebook: { label: 'Facebook', configured: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) },
  github: { label: 'GitHub', configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) },
  microsoft: { label: 'Microsoft', configured: Boolean(process.env.MICROSOFT_CLIENT_ID) },
  apple: { label: 'Apple', configured: Boolean(process.env.APPLE_CLIENT_ID) },
};

const LoginSchema = z.object({
  mode: z.enum(['login', 'signup']).optional().default('login'),
  provider: z.string().max(30).optional().default('email'),
  email: z.string().max(200).optional().default(''),
  password: z.string().max(200).optional().default(''),
  name: z.string().max(60).optional().default(''),
});

const SignupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(60),
  email: z.string().trim().email('Enter a valid email address.').max(200),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(200),
});

function resolveRoleForEmail(cleanEmail) {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (adminEmail && cleanEmail === adminEmail) return 'admin';
  // First registered local email account becomes admin for single-owner setups.
  return countRegisteredUsers() === 0 ? 'admin' : 'user';
}

router.get('/providers', async (_req, res) => {
  const sb = await getSupabaseProviderStatus();
  res.json({
    supabaseEnabled: isSupabaseEnabled(),
    email: { label: 'Email', configured: true },
    google: { label: 'Google', configured: Boolean(sb?.google || OAUTH_PROVIDERS.google.configured) },
    facebook: { label: 'Facebook', configured: Boolean(sb?.facebook || OAUTH_PROVIDERS.facebook.configured) },
    github: { label: 'GitHub', configured: Boolean(sb?.github || OAUTH_PROVIDERS.github.configured) },
    microsoft: { label: 'Microsoft', configured: Boolean(sb?.microsoft || OAUTH_PROVIDERS.microsoft.configured) },
    apple: { label: 'Apple', configured: Boolean(sb?.apple || OAUTH_PROVIDERS.apple.configured) },
  });
});

router.get('/oauth/:provider', async (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  if (!['google', 'facebook', 'github', 'microsoft', 'apple'].includes(provider)) {
    return res.status(400).json({ error: 'Unsupported OAuth provider.' });
  }
  const redirectTo = `${req.protocol}://${req.get('host')}/`;
  const { url, error } = await getSupabaseOAuthUrl(provider, redirectTo);
  if (error || !url) {
    return res.status(400).json({ error: error || 'OAuth provider is not enabled.' });
  }
  return res.redirect(url);
});

router.post('/session', async (req, res) => {
  const parsed = z.object({ accessToken: z.string().min(10) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid accessToken is required.' });
  try {
    const sbUser = await getSupabaseUser(parsed.data.accessToken);
    if (!sbUser) return res.status(401).json({ error: 'Invalid or expired Supabase session.' });

    const provider = sbUser.app_metadata?.provider || 'supabase';
    const email = (sbUser.email || '').toLowerCase();
    const metaName = sbUser.user_metadata?.full_name || sbUser.user_metadata?.name || '';
    const remoteProfile = await loadProfileFromSupabase(sbUser.id, parsed.data.accessToken);
    const merged = { ...loadProfile(sbUser.id), ...(remoteProfile || {}) };
    if (metaName && !merged.name) merged.name = metaName;
    if (email) merged.email = email;
    merged.account_provider = provider;
    const saved = await saveProfile(sbUser.id, merged);
    void syncProfileToSupabase(sbUser.id, saved, parsed.data.accessToken);

    const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const role = adminEmail && email === adminEmail ? 'admin' : 'user';
    const userPayload = {
      userId: sbUser.id,
      provider,
      role,
      name: saved.name || metaName || email.split('@')[0] || 'Friend',
      email,
      supabaseAccessToken: parsed.data.accessToken,
    };
    const token = signAuthToken(userPayload);
    setSessionCookie(req, res, token);
    logEvent({ category: 'auth', userId: sbUser.id, action: 'oauth_session', detail: provider });
    return res.json({
      token,
      user: { userId: userPayload.userId, provider, role, name: userPayload.name, email },
      profile: saved,
    });
  } catch (err) {
    logEvent({ level: 'error', category: 'auth', action: 'oauth_session', status: 'error', detail: err.message });
    return res.status(500).json({ error: 'Could not verify Supabase session.' });
  }
});

router.post('/signup', async (req, res) => {
  const parsed = SignupSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup input.' });
  }
  const { name, email, password } = parsed.data;
  const cleanEmail = email.toLowerCase();

  try {
    if (getUserByEmail(cleanEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }
    const role = resolveRoleForEmail(cleanEmail);
    const created = createUser({
      email: cleanEmail,
      name,
      passwordHash: hashPassword(password),
      provider: 'email',
      role,
    });
    const savedProfile = await saveProfile(created.id, { name, email: cleanEmail, account_provider: 'email' });
    const sessionUser = { userId: created.id, provider: 'email', role: created.role, name: created.name, email: cleanEmail };
    const token = signAuthToken(sessionUser);
    setSessionCookie(req, res, token);
    logEvent({ category: 'auth', userId: created.id, action: 'signup_email', detail: `role=${role}` });
    return res.status(201).json({ token, user: sessionUser, profile: savedProfile });
  } catch (err) {
    logEvent({ level: 'error', category: 'auth', action: 'signup_email', status: 'error', detail: err.message });
    return res.status(500).json({ error: 'Could not create account.' });
  }
});

router.post('/login', async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login payload.' });
  }
  try {
    const { mode, provider, email, password, name } = parsed.data;
    const cleanProvider = provider.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'email';
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    if (cleanProvider === 'guest') {
      const existing = loadProfile('user1');
      const merged = { ...existing, account_provider: 'guest' };
      if (cleanName && !merged.name) merged.name = cleanName;
      const saved = await saveProfile('user1', merged);
      const guestUser = {
        userId: 'user1',
        provider: 'guest',
        role: 'guest',
        name: saved.name || cleanName || 'Soumya',
        email: '',
      };
      const token = signAuthToken(guestUser);
      setSessionCookie(req, res, token);
      logEvent({ category: 'auth', userId: 'user1', action: 'login_guest' });
      return res.json({ token, user: guestUser, profile: saved });
    }

    if (!cleanEmail || !z.string().email().safeParse(cleanEmail).success) {
      return res.status(400).json({ error: 'Valid email is required to sign in.' });
    }

    // Local SQLite email + password authentication (preferred & works offline)
    if (cleanProvider === 'email') {
      if (mode === 'signup') {
        if (!password || password.length < 8) {
          return res.status(400).json({ error: 'Password must be at least 8 characters to create an account.' });
        }
        const existingLocal = getUserByEmail(cleanEmail);
        if (existingLocal) {
          return res.status(409).json({ error: 'An account with this email already exists.' });
        }
        const role = resolveRoleForEmail(cleanEmail);
        const created = createUser({
          email: cleanEmail,
          name: cleanName || cleanEmail.split('@')[0],
          passwordHash: hashPassword(password),
          provider: 'email',
          role,
        });
        const saved = await saveProfile(created.id, { name: created.name, email: cleanEmail, account_provider: 'email' });
        const sessionUser = { userId: created.id, provider: 'email', role: created.role, name: created.name, email: cleanEmail };
        const token = signAuthToken(sessionUser);
        setSessionCookie(req, res, token);
        logEvent({ category: 'auth', userId: created.id, action: 'signup_email', detail: `role=${role}` });
        return res.json({ token, user: sessionUser, profile: saved });
      }

      const localUser = getUserByEmail(cleanEmail);
      if (localUser) {
        if (!verifyPassword(password, localUser.password_hash)) {
          logEvent({ level: 'warn', category: 'auth', userId: localUser.id, action: 'login_failed', status: 'denied' });
          return res.status(401).json({ error: 'Incorrect email or password.' });
        }
        const saved = loadProfile(localUser.id);
        const sessionUser = {
          userId: localUser.id,
          provider: 'email',
          role: localUser.role || 'user',
          name: saved.name || localUser.name || cleanEmail.split('@')[0],
          email: cleanEmail,
        };
        const token = signAuthToken(sessionUser);
        setSessionCookie(req, res, token);
        logEvent({ category: 'auth', userId: localUser.id, action: 'login_email' });
        return res.json({ token, user: sessionUser, profile: saved });
      }

      // Fallback to Supabase Email Auth if user registered there and Supabase is enabled
      if (password && isSupabaseEnabled()) {
        const authRes = await supabaseSignIn(cleanEmail, password);
        if (authRes.error) return res.status(401).json({ error: authRes.error });
        const sbUser = authRes.user;
        const accessToken = authRes.session.access_token;
        const remoteProfile = await loadProfileFromSupabase(sbUser.id, accessToken);
        const merged = { ...loadProfile(sbUser.id), ...(remoteProfile || {}), email: cleanEmail, account_provider: 'supabase' };
        const saved = await saveProfile(sbUser.id, merged);
        const sessionUser = {
          userId: sbUser.id,
          provider: 'supabase',
          role: resolveRoleForEmail(cleanEmail),
          name: saved.name || cleanName || cleanEmail.split('@')[0],
          email: cleanEmail,
          supabaseAccessToken: accessToken,
        };
        const token = signAuthToken(sessionUser);
        setSessionCookie(req, res, token);
        return res.json({
          token,
          user: { userId: sessionUser.userId, provider: 'supabase', role: sessionUser.role, name: sessionUser.name, email: cleanEmail },
          profile: saved,
        });
      }

      return res.status(401).json({ error: 'No account found for that email. Click "New user? Create account" first.' });
    }

    // Local social-provider fallback when OAuth isn't configured in Supabase
    const userId = `${cleanProvider}_${cleanEmail.replace(/[^a-z0-9._-]/g, '_')}`;
    const existing = loadProfile(userId);
    const merged = { ...existing, email: cleanEmail, account_provider: cleanProvider };
    if (cleanName && !merged.name) merged.name = cleanName;
    const saved = await saveProfile(userId, merged);
    const sessionUser = {
      userId,
      provider: cleanProvider,
      role: 'user',
      name: saved.name || cleanName || cleanEmail.split('@')[0] || 'Friend',
      email: cleanEmail,
    };
    const token = signAuthToken(sessionUser);
    setSessionCookie(req, res, token);
    logEvent({ category: 'auth', userId, action: `login_${cleanProvider}` });
    return res.json({ token, user: sessionUser, profile: saved });
  } catch (err) {
    logEvent({ level: 'error', category: 'auth', action: 'login', status: 'error', detail: err.message });
    return res.status(500).json({ error: 'Could not sign in.' });
  }
});

router.post('/logout', (req, res) => {
  const user = resolveUser(req);
  clearSessionCookie(res);
  logEvent({ category: 'auth', userId: user.userId, action: 'logout' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = resolveUser(req);
  if (!user.authenticated) {
    return res.status(401).json({ error: 'Not signed in' });
  }
  return res.json({
    user: { userId: user.userId, provider: user.provider, role: user.role, name: user.name, email: user.email },
    profile: loadProfile(user.userId),
  });
});

router.post('/display-name', async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Display name (1-60 chars) is required.' });
  try {
    const user = resolveUser(req);
    const cleanName = parsed.data.name;
    await updateProfileField(user.userId, 'name', cleanName);
    if (user.provider === 'email' && user.userId !== 'user1') {
      updateUserName(user.userId, cleanName);
    }
    const updatedUser = {
      userId: user.userId,
      provider: user.provider || 'guest',
      role: user.role || 'guest',
      name: cleanName,
      email: user.email || '',
      ...(user.supabaseAccessToken ? { supabaseAccessToken: user.supabaseAccessToken } : {}),
    };
    const token = signAuthToken(updatedUser);
    setSessionCookie(req, res, token);
    const latest = loadProfile(user.userId);
    if (user.supabaseAccessToken) void syncProfileToSupabase(user.userId, latest, user.supabaseAccessToken);
    return res.json({
      ok: true,
      token,
      user: { userId: updatedUser.userId, provider: updatedUser.provider, role: updatedUser.role, name: cleanName, email: updatedUser.email },
      profile: latest,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Could not update display name.' });
  }
});

export default router;
