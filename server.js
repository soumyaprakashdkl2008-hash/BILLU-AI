import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';

// Prefer IPv4 when resolving external APIs to avoid 10s IPv6 connect timeouts on some networks.
dns.setDefaultResultOrder('ipv4first');
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRunConfig,
  getFunctionCalls,
  getFunctionResponses,
  InMemoryRunner,
  isFinalResponse,
  StreamingMode,
  stringifyContent,
} from '@google/adk';
import { loadProfile, MODEL_NAME, rootAgent, saveProfile } from './agent.js';
import { listKnowledgeFiles } from './knowledge.js';
import {
  clearMessagesInSupabase,
  getSupabaseOAuthUrl,
  getSupabaseProviderStatus,
  getSupabaseUser,
  isSupabaseEnabled,
  loadMessagesFromSupabase,
  loadProfileFromSupabase,
  saveMessageToSupabase,
  supabaseSignIn,
  supabaseSignUp,
  syncProfileToSupabase,
} from './supabase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three/build')));
app.use(express.static(path.join(__dirname, 'public')));

const APP_NAME = 'billu_ai_app';
const runner = new InMemoryRunner({ agent: rootAgent, appName: APP_NAME });
const sessions = new Map();
const sseRunConfig = createRunConfig({ streamingMode: StreamingMode.SSE });
const REQUEST_TIMEOUT_MS = 45000;

/** Load or create a persistent local secret so auth tokens survive server restarts. */
function getAuthSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const secretFile = path.join(__dirname, '.session_secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf-8').trim();
    if (existing) return existing;
  } catch {
    // create below
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretFile, generated, 'utf-8');
  } catch {
    // fallback in memory if disk write fails
  }
  return generated;
}

const AUTH_SECRET = getAuthSecret();

const OAUTH_PROVIDERS = {
  google: { label: 'Google', configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) },
  facebook: { label: 'Facebook', configured: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET) },
  github: { label: 'GitHub', configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET) },
  microsoft: { label: 'Microsoft', configured: Boolean(process.env.MICROSOFT_CLIENT_ID) },
  apple: { label: 'Apple', configured: Boolean(process.env.APPLE_CLIENT_ID) },
};

/** Sign a short session payload using HMAC-SHA256 so tokens cannot be forged. */
function signAuthToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/** Verify a bearer token and return the decoded user object, or null if invalid. */
function verifyAuthToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
}

/** Resolve the current user from the Authorization header or fallback userId. */
function resolveUser(req) {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const decoded = verifyAuthToken(bearer);
  if (decoded?.userId) return { ...decoded, authenticated: true };
  const raw = req.body?.userId;
  const fallbackId = typeof raw === 'string' && raw.trim() ? raw.trim() : 'user1';
  return { userId: fallbackId, provider: 'local', name: '', email: '', authenticated: false };
}

/** Get an existing ADK session for this user or create a new one. */
async function getOrCreateSession(userId) {
  let sessionId = sessions.get(userId);
  if (!sessionId) {
    const session = await runner.sessionService.createSession({
      appName: APP_NAME,
      userId,
    });
    sessionId = session.id;
    sessions.set(userId, sessionId);
  }
  return sessionId;
}

/** Extract visible text from a streaming event while skipping internal thought parts. */
function extractText(event) {
  return (event.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

/** Turn ADK/Gemini errors into plain, helpful messages without leaking secrets. */
function formatAdkError(errOrEvent) {
  const raw =
    typeof errOrEvent === 'string'
      ? errOrEvent
      : errOrEvent?.errorMessage || errOrEvent?.message || 'Model request failed';
  let text = String(raw);
  try {
    const parsed = JSON.parse(text);
    if (parsed?.error?.message) {
      text = `${parsed.error.code ?? errOrEvent?.errorCode ?? ''} ${parsed.error.message}`.trim();
    }
  } catch {
    // plain text error
  }

  const lower = text.toLowerCase();
  if (
    !process.env.GEMINI_API_KEY ||
    lower.includes('api_key') ||
    lower.includes('api key') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'Your GEMINI_API_KEY in .env appears missing or invalid. Update .env and restart the server.';
  }
  if (lower.includes('404') || (lower.includes('model') && lower.includes('not found'))) {
    return `The model "${MODEL_NAME}" was not found or is unavailable. Check MODEL_NAME in .env.`;
  }
  if (lower.includes('503') || lower.includes('high demand') || lower.includes('unavailable')) {
    return 'Gemini is temporarily busy (503). Please try again in a few seconds.';
  }
  if (lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('econnreset')) {
    return 'Could not reach the Gemini API (temporary network/DNS error). Please try again.';
  }
  if (lower.includes('abort')) {
    return `The model "${MODEL_NAME}" timed out before replying. Try again or switch MODEL_NAME in .env.`;
  }
  return text;
}

function isTransientErrorText(text) {
  const lower = String(text || '').toLowerCase();
  return (
    lower.includes('fetch failed') ||
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('econnreset')
  );
}

/** Validate incoming chat body and build Gemini Content parts safely. */
function validateAndBuildParts(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be JSON.' };
  }
  const { message = '', attachments = [] } = body;
  if (typeof message !== 'string') {
    return { error: 'message must be a string.' };
  }
  if (message.length > 16000) {
    return { error: 'message is too long (max 16,000 characters).' };
  }
  if (!Array.isArray(attachments)) {
    return { error: 'attachments must be an array.' };
  }

  const parts = [];
  let textBody = message.trim();
  const docNotes = [];

  for (const item of attachments.slice(0, 5)) {
    if (!item || typeof item.name !== 'string') continue;
    const safeName = item.name.slice(0, 120);
    if (typeof item.textContent === 'string' && item.textContent.length > 0) {
      docNotes.push(
        `\n\n--- Attached document: ${safeName} (${item.mimeType || 'text/plain'}) ---\n${item.textContent.slice(0, 60000)}`
      );
    } else if (typeof item.base64Data === 'string' && item.base64Data.length > 0 && item.mimeType) {
      parts.push({
        inlineData: {
          data: item.base64Data,
          mimeType: String(item.mimeType).slice(0, 100),
        },
      });
    }
  }

  if (!textBody && (docNotes.length > 0 || parts.length > 0)) {
    textBody = 'Please inspect the attached file(s) and summarize or help with them.';
  }

  if (!textBody && !docNotes.length && !parts.length) {
    return { error: 'Please enter a message or attach a file.' };
  }

  parts.unshift({ text: `${textBody}${docNotes.join('')}` });
  return { parts };
}

app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    agent: 'BILLU AI',
    symbol: '🐱',
    model: MODEL_NAME,
    knowledgeFiles: listKnowledgeFiles().length,
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    supabaseConfigured: isSupabaseEnabled(),
  });
});

app.get('/knowledge', (_req, res) => {
  const knowledgeDir = path.join(__dirname, 'knowledge');
  const files = listKnowledgeFiles(knowledgeDir).map((f) =>
    path.relative(knowledgeDir, f).replace(/\\/g, '/')
  );
  res.json({ files });
});

app.get('/auth/providers', async (_req, res) => {
  const sb = await getSupabaseProviderStatus();
  res.json({
    supabaseEnabled: isSupabaseEnabled(),
    email: { label: 'Email', configured: Boolean(sb?.email) },
    google: { label: 'Google', configured: Boolean(sb?.google || OAUTH_PROVIDERS.google.configured) },
    facebook: { label: 'Facebook', configured: Boolean(sb?.facebook || OAUTH_PROVIDERS.facebook.configured) },
    github: { label: 'GitHub', configured: Boolean(sb?.github || OAUTH_PROVIDERS.github.configured) },
    microsoft: { label: 'Microsoft', configured: Boolean(sb?.microsoft || OAUTH_PROVIDERS.microsoft.configured) },
    apple: { label: 'Apple', configured: Boolean(sb?.apple || OAUTH_PROVIDERS.apple.configured) },
  });
});

app.get('/auth/oauth/:provider', async (req, res) => {
  const provider = String(req.params.provider || '').toLowerCase();
  if (!['google', 'facebook', 'github', 'microsoft', 'apple'].includes(provider)) {
    return res.status(400).json({ error: 'Unsupported OAuth provider.' });
  }
  const redirectTo = `${req.protocol}://${req.get('host')}/`;
  const { url, error } = await getSupabaseOAuthUrl(provider, redirectTo);
  if (error || !url) {
    return res.status(400).json({ error: error || 'OAuth provider is not enabled.' });
  }
  res.redirect(url);
});

app.post('/auth/session', async (req, res) => {
  try {
    const { accessToken } = req.body ?? {};
    const sbUser = await getSupabaseUser(accessToken);
    if (!sbUser) {
      return res.status(401).json({ error: 'Invalid or expired Supabase session.' });
    }
    const provider = sbUser.app_metadata?.provider || 'supabase';
    const email = (sbUser.email || '').toLowerCase();
    const metaName = sbUser.user_metadata?.full_name || sbUser.user_metadata?.name || '';
    const remoteProfile = await loadProfileFromSupabase(sbUser.id, accessToken);
    const localProfile = loadProfile(sbUser.id);
    const merged = { ...localProfile, ...(remoteProfile || {}) };
    if (metaName && !merged.name) merged.name = metaName;
    if (email) merged.email = email;
    merged.account_provider = provider;
    const saved = await saveProfile(sbUser.id, merged);
    void syncProfileToSupabase(sbUser.id, saved, accessToken);

    const user = {
      userId: sbUser.id,
      provider,
      name: saved.name || metaName || email.split('@')[0] || 'Friend',
      email,
      supabaseAccessToken: accessToken,
    };
    const token = signAuthToken(user);
    res.json({
      token,
      user: { userId: user.userId, provider: user.provider, name: user.name, email: user.email },
      profile: saved,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not verify Supabase session.' });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const { mode = 'login', provider = 'email', email = '', password = '', name = '' } = req.body ?? {};
    const cleanProvider = String(provider).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'email';
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanName = String(name).trim();

    if (cleanProvider !== 'guest' && !cleanEmail) {
      return res.status(400).json({ error: 'Email is required to sign in.' });
    }

    // Use real Supabase Email/Password Auth when password is provided on email sign-in.
    if (cleanProvider === 'email' && password && isSupabaseEnabled()) {
      const authRes =
        mode === 'signup'
          ? await supabaseSignUp(cleanEmail, String(password), cleanName)
          : await supabaseSignIn(cleanEmail, String(password));

      if (authRes.error) {
        return res.status(401).json({ error: authRes.error });
      }
      if (!authRes.session) {
        return res.json({
          needsConfirmation: true,
          message: 'Account created! Please check your email to confirm, then sign in.',
        });
      }

      const sbUser = authRes.user;
      const accessToken = authRes.session.access_token;
      const remoteProfile = await loadProfileFromSupabase(sbUser.id, accessToken);
      const localProfile = loadProfile(sbUser.id);
      const merged = { ...localProfile, ...(remoteProfile || {}) };
      const metaName = cleanName || sbUser.user_metadata?.name || '';
      if (metaName && !merged.name) merged.name = metaName;
      merged.email = cleanEmail;
      merged.account_provider = 'supabase';
      const saved = await saveProfile(sbUser.id, merged);
      void syncProfileToSupabase(sbUser.id, saved, accessToken);

      const user = {
        userId: sbUser.id,
        provider: 'supabase',
        name: saved.name || metaName || cleanEmail.split('@')[0] || 'Friend',
        email: cleanEmail,
        supabaseAccessToken: accessToken,
      };
      const token = signAuthToken(user);
      return res.json({
        token,
        user: { userId: user.userId, provider: user.provider, name: user.name, email: user.email },
        profile: saved,
      });
    }

    const userId =
      cleanProvider === 'guest'
        ? 'user1'
        : `${cleanProvider}_${cleanEmail.replace(/[^a-z0-9._-]/g, '_')}`;

    const existing = loadProfile(userId);
    const merged = { ...existing };
    if (cleanName && !merged.name) merged.name = cleanName;
    if (cleanEmail) merged.email = cleanEmail;
    merged.account_provider = cleanProvider;
    const saved = await saveProfile(userId, merged);

    const user = {
      userId,
      provider: cleanProvider,
      name: saved.name || cleanName || cleanEmail.split('@')[0] || 'Friend',
      email: cleanEmail,
    };
    const token = signAuthToken(user);
    res.json({ token, user, profile: saved });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not sign in' });
  }
});

app.get('/auth/me', (req, res) => {
  const user = resolveUser(req);
  if (!user.authenticated) {
    return res.status(401).json({ error: 'Not signed in' });
  }
  res.json({
    user: { userId: user.userId, provider: user.provider, name: user.name, email: user.email },
    profile: loadProfile(user.userId),
  });
});

app.get('/profile', (req, res) => {
  const user = resolveUser(req);
  res.json(loadProfile(user.userId));
});

app.get('/chat/history', async (req, res) => {
  const user = resolveUser(req);
  if (!user.authenticated || !user.supabaseAccessToken) {
    return res.json({ messages: [] });
  }
  const messages = await loadMessagesFromSupabase(user.userId, user.supabaseAccessToken);
  res.json({ messages });
});

app.post('/chat/clear', (req, res) => {
  const user = resolveUser(req);
  sessions.delete(user.userId);
  if (user.supabaseAccessToken) {
    void clearMessagesInSupabase(user.userId, user.supabaseAccessToken);
  }
  res.json({ ok: true });
});

app.post('/chat', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({
      error: 'Your GEMINI_API_KEY is missing in .env. Add it and restart the server.',
    });
  }

  const built = validateAndBuildParts(req.body);
  if (built.error) {
    return res.status(400).json({ error: built.error });
  }

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

  try {
    const user = resolveUser(req);
    const sessionId = await getOrCreateSession(user.userId);
    let reply = '';

    for await (const event of runner.runAsync({
      userId: user.userId,
      sessionId,
      newMessage: { role: 'user', parts: built.parts },
      abortSignal: timeoutController.signal,
    })) {
      if (event.errorMessage || event.errorCode) {
        const errText = formatAdkError(event);
        console.error(`ADK error (${event.errorCode ?? 'unknown'}): ${errText}`);
        return res.status(502).json({ error: errText });
      }
      if (event.author === 'user') continue;
      if (isFinalResponse(event)) {
        reply += stringifyContent(event);
      }
    }

    const finalReply = reply.trim();
    const latestProfile = loadProfile(user.userId);
    if (user.supabaseAccessToken) {
      void syncProfileToSupabase(user.userId, latestProfile, user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'user', req.body?.message || '(attachment)', user.supabaseAccessToken);
      if (finalReply) void saveMessageToSupabase(user.userId, 'assistant', finalReply, user.supabaseAccessToken);
    }
    res.json({ reply: finalReply, profile: latestProfile });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: formatAdkError(err) });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/chat/stream', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({
      error: 'Your GEMINI_API_KEY is missing in .env. Add it and restart the server.',
    });
  }

  const built = validateAndBuildParts(req.body);
  if (built.error) {
    return res.status(400).json({ error: built.error });
  }

  const user = resolveUser(req);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let finished = false;
  let clientClosed = false;
  const clientAbort = new AbortController();
  const timeoutAbort = new AbortController();

  res.on('close', () => {
    if (!finished) {
      clientClosed = true;
      clientAbort.abort();
    }
  });

  const timeoutTimer = setTimeout(() => timeoutAbort.abort(), REQUEST_TIMEOUT_MS);
  const keepaliveTimer = setInterval(() => {
    if (!finished && !res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 10000);

  const sendEvent = (payload) => {
    if (!finished && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const sessionId = await getOrCreateSession(user.userId);
    const signal = AbortSignal.any([clientAbort.signal, timeoutAbort.signal]);
    let sentAnyVisibleChunk = false;
    let accumulatedReply = '';

    for (let attempt = 0; attempt < 2; attempt++) {
      let sentInCurrentTurn = false;
      let retryableErr = null;

      for await (const event of runner.runAsync({
        userId: user.userId,
        sessionId,
        newMessage: { role: 'user', parts: built.parts },
        runConfig: sseRunConfig,
        abortSignal: signal,
      })) {
        if (event.errorMessage || event.errorCode) {
          const rawErr = event.errorMessage || event.errorCode || '';
          if (attempt === 0 && !sentAnyVisibleChunk && isTransientErrorText(rawErr)) {
            retryableErr = rawErr;
            break;
          }
          sendEvent({ error: formatAdkError(event) });
          retryableErr = null;
          break;
        }
        if (event.author === 'user') continue;

        if (getFunctionCalls(event).length > 0 || getFunctionResponses(event).length > 0) {
          sentInCurrentTurn = false;
          continue;
        }

        if (event.partial) {
          const delta = extractText(event);
          if (delta) {
            sentAnyVisibleChunk = true;
            sentInCurrentTurn = true;
            accumulatedReply += delta;
            sendEvent({ delta });
          }
        } else if (isFinalResponse(event) && !sentInCurrentTurn) {
          const delta = stringifyContent(event).trim();
          if (delta) {
            sentAnyVisibleChunk = true;
            sentInCurrentTurn = true;
            accumulatedReply += delta;
            sendEvent({ delta });
          }
        }
      }

      if (!retryableErr || clientClosed || timeoutAbort.signal.aborted) break;
      await new Promise((r) => setTimeout(r, 400));
    }

    if (user.supabaseAccessToken && accumulatedReply.trim()) {
      void syncProfileToSupabase(user.userId, loadProfile(user.userId), user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'user', req.body?.message || '(attachment)', user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'assistant', accumulatedReply.trim(), user.supabaseAccessToken);
    }

    if (timeoutAbort.signal.aborted && !clientClosed) {
      sendEvent({
        error: `The model "${MODEL_NAME}" timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Try again or check MODEL_NAME in .env.`,
      });
    }

    sendEvent({ done: true });
  } catch (err) {
    if (timeoutAbort.signal.aborted && !clientClosed) {
      sendEvent({
        error: `The model "${MODEL_NAME}" timed out after ${REQUEST_TIMEOUT_MS / 1000}s. Try again or check MODEL_NAME in .env.`,
      });
    } else if (!clientClosed) {
      console.error(err);
      sendEvent({ error: formatAdkError(err) });
    }
  } finally {
    clearTimeout(timeoutTimer);
    clearInterval(keepaliveTimer);
    finished = true;
    if (!res.writableEnded) res.end();
  }
});

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => console.log(`BILLU AI 🐱 open at http://localhost:${PORT}`));

async function shutdown() {
  server.close();
  await runner.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
