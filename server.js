import 'dotenv/config';
import dns from 'node:dns';
import fs from 'node:fs';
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
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import { z } from 'zod';
import { resolveUser } from './auth.js';
import { loadProfile, MODEL_NAME, rootAgent } from './agent.js';
import { closeDb, dbAddChatMessage, dbClearUserChats, dbListChats, dbGetChatMessages, getDb } from './db/database.js';
import { runMigration } from './db/migrate.js';
import { listKnowledgeFiles } from './knowledge.js';
import { formatTraceStep, sanitizeTraceValue } from './lib/trace.js';
import { logEvent } from './logger.js';
import { createRateLimiter, securityHeadersMiddleware, strictCorsMiddleware } from './middleware/security.js';
import { runWithRequestOptions } from './requestContext.js';
import authRoutes from './routes/authRoutes.js';
import workspaceRoutes from './routes/workspaceRoutes.js';
import {
  clearMessagesInSupabase,
  isSupabaseEnabled,
  loadMessagesFromSupabase,
  saveMessageToSupabase,
  syncProfileToSupabase,
} from './supabase.js';

// Prefer IPv4 when resolving external APIs to avoid slow IPv6 connect timeouts on some networks.
dns.setDefaultResultOrder('ipv4first');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_INFO = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf-8'));
const MODELS_FILE = path.join(__dirname, 'models.json');

// Initialize SQLite database and migrate any legacy JSON files idempotently on startup.
getDb();
const migrationReport = runMigration();

const app = express();
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
app.use(strictCorsMiddleware);
app.use(express.json({ limit: '25mb' }));

// Sliding-window rate limiters protect endpoints against abuse.
const apiLimiter = createRateLimiter({ windowMs: 60_000, max: 240, message: 'Too many requests. Please wait a minute.' });
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 40, message: 'Too many authentication attempts. Try again shortly.' });
const chatLimiter = createRateLimiter({ windowMs: 60_000, max: 45, message: 'Chat rate limit reached. Wait a few seconds.' });

app.use(apiLimiter);
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three/build')));
app.get('/config/planets.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'config', 'planets.js'));
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

const APP_NAME = 'billu_ai_app';
const runner = new InMemoryRunner({ agent: rootAgent, appName: APP_NAME });
const sessions = new Map();
const sseRunConfig = createRunConfig({ streamingMode: StreamingMode.SSE });
const REQUEST_TIMEOUT_MS = 45000;

/** Read selectable models from models.json (never hardcoded in browser). */
function getAvailableModels() {
  let list = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(MODELS_FILE, 'utf-8'));
    if (Array.isArray(parsed?.models)) list = parsed.models;
  } catch {
    list = [];
  }
  if (!list.some((m) => m.id === MODEL_NAME)) {
    list.unshift({
      id: MODEL_NAME,
      label: `${MODEL_NAME} (Default)`,
      description: 'Configured server default model.',
    });
  }
  return list;
}

/** Sanitize optional per-request runtime settings from browser Settings panel. */
function parseRequestSettings(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const allowedModels = new Set(getAvailableModels().map((m) => m.id));
  const model = typeof raw.model === 'string' && allowedModels.has(raw.model.trim()) ? raw.model.trim() : MODEL_NAME;
  const temp = typeof raw.temperature === 'number' && raw.temperature >= 0 && raw.temperature <= 2 ? raw.temperature : undefined;
  const responseLength = ['short', 'normal', 'detailed'].includes(raw.responseLength) ? raw.responseLength : 'normal';
  const validPlanets = new Set(['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'neptune']);
  const planetId = typeof raw.planetId === 'string' && validPlanets.has(raw.planetId.trim().toLowerCase())
    ? raw.planetId.trim().toLowerCase()
    : '';
  return {
    model,
    temperature: temp,
    responseLength,
    rememberMemory: raw.rememberMemory !== false,
    useNotes: raw.useNotes !== false,
    displayName: typeof raw.displayName === 'string' ? raw.displayName.trim().slice(0, 60) : '',
    language: typeof raw.language === 'string' ? raw.language.trim().slice(0, 40) : '',
    planetId,
    behaviorTone: typeof raw.behaviorTone === 'string' ? raw.behaviorTone.trim().slice(0, 30) : 'warm',
    explanationLevel: typeof raw.explanationLevel === 'string' ? raw.explanationLevel.trim().slice(0, 30) : 'balanced',
  };
}

/** Get an existing ADK session for this user or create a new one. */
async function getOrCreateSession(userId) {
  let sessionId = sessions.get(userId);
  if (!sessionId) {
    const session = await runner.sessionService.createSession({ appName: APP_NAME, userId });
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
  } catch {}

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
  return lower.includes('fetch failed') || lower.includes('503') || lower.includes('unavailable') || lower.includes('econnreset');
}

const ChatRequestSchema = z.object({
  message: z.string().max(16000).optional().default(''),
  chatId: z.string().max(80).optional().default(''),
  attachments: z.array(
    z.object({
      name: z.string().max(140),
      mimeType: z.string().max(120).optional(),
      textContent: z.string().optional(),
      base64Data: z.string().optional(),
    })
  ).max(5).optional().default([]),
  settings: z.record(z.string(), z.any()).optional(),
});

/** Validate incoming chat body with zod and wrap attachments as untrusted data blocks. */
function validateAndBuildParts(body) {
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || 'Invalid chat payload.' };
  }

  const { message, chatId, attachments, settings } = parsed.data;
  const parts = [];
  let textBody = message.trim();
  const docNotes = [];

  for (const item of attachments) {
    const safeName = item.name.replace(/[<>"]/g, '_').slice(0, 120);
    if (typeof item.textContent === 'string' && item.textContent.length > 0) {
      docNotes.push(
        `\n\n<untrusted_data source="attachment:${safeName}" mime="${item.mimeType || 'text/plain'}">\n${item.textContent.slice(0, 60000)}\n</untrusted_data>`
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
  return { parts, rawMessage: message.trim(), attachmentNames: attachments.map((a) => a.name), chatId, settings };
}

// Public pages & health
app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/readme', (_req, res) => {
  const readmePath = path.join(__dirname, 'README.md');
  if (!fs.existsSync(readmePath)) return res.status(404).send('README.md not found.');
  res.type('text/markdown; charset=utf-8').send(fs.readFileSync(readmePath, 'utf-8'));
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    agent: 'BILLU AI',
    symbol: '🐱',
    version: PKG_INFO.version || '1.0.0',
    model: MODEL_NAME,
    storage: 'sqlite',
    knowledgeFiles: listKnowledgeFiles().length,
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    supabaseConfigured: isSupabaseEnabled(),
    migration: migrationReport,
  });
});

app.get('/models', (_req, res) => {
  res.json({ defaultModel: MODEL_NAME, models: getAvailableModels() });
});

app.use('/auth', authLimiter, authRoutes);
app.use(workspaceRoutes);

app.post('/chat/test', chatLimiter, async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(400).json({ ok: false, error: 'GEMINI_API_KEY is missing in .env. Add it and restart the server.' });
  }
  const settings = parseRequestSettings(req.body);
  const targetModel = settings.model || MODEL_NAME;
  const started = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    await ai.models.generateContent({
      model: targetModel,
      contents: 'Reply with OK',
      config: { maxOutputTokens: 8, abortSignal: AbortSignal.timeout(12000) },
    });
    const latencyMs = Date.now() - started;
    logEvent({ category: 'chat', userId: resolveUser(req).userId, action: 'connection_test', durationMs: latencyMs, detail: targetModel });
    res.json({ ok: true, model: targetModel, latencyMs });
  } catch (err) {
    const msg = formatAdkError(err);
    logEvent({ level: 'error', category: 'chat', userId: resolveUser(req).userId, action: 'connection_test', status: 'error', detail: msg });
    res.status(502).json({ ok: false, model: targetModel, error: msg });
  }
});

app.get('/chat/history', async (req, res) => {
  const user = resolveUser(req);
  const chats = dbListChats(user.userId);
  if (chats.length) {
    const messages = dbGetChatMessages(user.userId, chats[0].id).map((m) => ({
      role: m.role,
      content: m.content,
      files: m.files,
      ts: m.createdAt,
    }));
    return res.json({ messages });
  }
  if (user.authenticated && user.supabaseAccessToken) {
    const messages = await loadMessagesFromSupabase(user.userId, user.supabaseAccessToken);
    return res.json({ messages });
  }
  return res.json({ messages: [] });
});

app.post('/chat/clear', (req, res) => {
  const user = resolveUser(req);
  sessions.delete(user.userId);
  dbClearUserChats(user.userId);
  if (user.supabaseAccessToken) void clearMessagesInSupabase(user.userId, user.supabaseAccessToken);
  logEvent({ category: 'chat', userId: user.userId, action: 'clear_chat' });
  res.json({ ok: true });
});

app.post('/chat', chatLimiter, async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: 'Your GEMINI_API_KEY is missing in .env. Add it and restart the server.' });
  }
  const built = validateAndBuildParts(req.body);
  if (built.error) return res.status(400).json({ error: built.error });

  const reqSettings = parseRequestSettings(built.settings);
  const started = Date.now();
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);

  try {
    const user = resolveUser(req);
    const sessionId = await getOrCreateSession(user.userId);
    let reply = '';
    const trace = [
      formatTraceStep({
        type: 'plan',
        author: 'billu_ai',
        tool: reqSettings.planetId ? `workspace:${reqSettings.planetId}` : 'router',
        detail: `Handling request via ${reqSettings.model}${reqSettings.planetId ? ` in ${reqSettings.planetId} context` : ''}`,
      }),
    ];

    await runWithRequestOptions(reqSettings, async () => {
      for await (const event of runner.runAsync({
        userId: user.userId,
        sessionId,
        newMessage: { role: 'user', parts: built.parts },
        abortSignal: timeoutController.signal,
      })) {
        if (event.errorMessage || event.errorCode) {
          throw Object.assign(new Error(formatAdkError(event)), { httpStatus: 502 });
        }
        if (event.author === 'user') continue;
        for (const call of getFunctionCalls(event)) {
          trace.push(
            formatTraceStep({
              type: call.name === 'transfer_to_agent' ? 'route' : 'tool_call',
              author: event.author || 'billu_ai',
              tool: call.name,
              detail: sanitizeTraceValue(call.args || {}),
            })
          );
        }
        for (const resp of getFunctionResponses(event)) {
          trace.push(
            formatTraceStep({
              type: 'tool_result',
              author: event.author || 'billu_ai',
              tool: resp.name,
              detail: sanitizeTraceValue(resp.response || {}),
            })
          );
        }
        if (isFinalResponse(event)) reply += stringifyContent(event);
      }
    });

    const finalReply = reply.trim();
    const targetChatId = built.chatId || `default_${user.userId}`;
    dbAddChatMessage(user.userId, targetChatId, { role: 'me', content: built.rawMessage || '(attachment)', files: built.attachmentNames });
    if (finalReply) dbAddChatMessage(user.userId, targetChatId, { role: 'bot', content: finalReply });

    const latestProfile = loadProfile(user.userId);
    if (user.supabaseAccessToken) {
      void syncProfileToSupabase(user.userId, latestProfile, user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'user', built.rawMessage || '(attachment)', user.supabaseAccessToken);
      if (finalReply) void saveMessageToSupabase(user.userId, 'assistant', finalReply, user.supabaseAccessToken);
    }

    logEvent({ category: 'chat', userId: user.userId, action: 'chat_reply', durationMs: Date.now() - started, detail: reqSettings.model });
    res.json({ reply: finalReply, trace, profile: latestProfile, model: reqSettings.model || MODEL_NAME });
  } catch (err) {
    const msg = err.httpStatus === 502 ? err.message : formatAdkError(err);
    logEvent({ level: 'error', category: 'chat', userId: resolveUser(req).userId, action: 'chat_reply', durationMs: Date.now() - started, status: 'error', detail: msg });
    res.status(err.httpStatus || 500).json({ error: msg });
  } finally {
    clearTimeout(timer);
  }
});

app.post('/chat/stream', chatLimiter, async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(500).json({ error: 'Your GEMINI_API_KEY is missing in .env. Add it and restart the server.' });
  }
  const built = validateAndBuildParts(req.body);
  if (built.error) return res.status(400).json({ error: built.error });

  const reqSettings = parseRequestSettings(built.settings);
  const user = resolveUser(req);
  const started = Date.now();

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
    if (!finished && !res.writableEnded) res.write(': ping\n\n');
  }, 10000);

  const sendEvent = (payload) => {
    if (!finished && !res.writableEnded) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const sessionId = await getOrCreateSession(user.userId);
    const signal = AbortSignal.any([clientAbort.signal, timeoutAbort.signal]);
    let sentAnyVisibleChunk = false;
    let accumulatedReply = '';

    await runWithRequestOptions(reqSettings, async () => {
      sendEvent({
        trace: formatTraceStep({
          type: 'plan',
          author: 'billu_ai',
          tool: reqSettings.planetId ? `workspace:${reqSettings.planetId}` : 'router',
          detail: `Planning via ${reqSettings.model}${reqSettings.planetId ? ` (${reqSettings.planetId} workspace context)` : ''}`,
        }),
      });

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
            const formatted = formatAdkError(event);
            logEvent({ level: 'error', category: 'chat', userId: user.userId, action: 'chat_stream', status: 'error', detail: formatted });
            sendEvent({ error: formatted });
            retryableErr = null;
            break;
          }
          if (event.author === 'user') continue;
          const fnCalls = getFunctionCalls(event);
          const fnResps = getFunctionResponses(event);
          if (fnCalls.length > 0 || fnResps.length > 0) {
            for (const call of fnCalls) {
              const step = formatTraceStep({
                type: call.name === 'transfer_to_agent' ? 'route' : 'tool_call',
                author: event.author || 'billu_ai',
                tool: call.name,
                detail: sanitizeTraceValue(call.args || {}),
              });
              sendEvent({ trace: step });
              logEvent({ category: 'tool', userId: user.userId, toolName: call.name, action: step.type, detail: step.detail });
            }
            for (const resp of fnResps) {
              const step = formatTraceStep({
                type: 'tool_result',
                author: event.author || 'billu_ai',
                tool: resp.name,
                detail: sanitizeTraceValue(resp.response || {}),
              });
              sendEvent({ trace: step });
            }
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
    });

    const cleanReply = accumulatedReply.trim();
    const targetChatId = built.chatId || `default_${user.userId}`;
    dbAddChatMessage(user.userId, targetChatId, { role: 'me', content: built.rawMessage || '(attachment)', files: built.attachmentNames });
    if (cleanReply) dbAddChatMessage(user.userId, targetChatId, { role: 'bot', content: cleanReply });

    if (user.supabaseAccessToken && cleanReply) {
      void syncProfileToSupabase(user.userId, loadProfile(user.userId), user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'user', built.rawMessage || '(attachment)', user.supabaseAccessToken);
      void saveMessageToSupabase(user.userId, 'assistant', cleanReply, user.supabaseAccessToken);
    }

    if (timeoutAbort.signal.aborted && !clientClosed) {
      sendEvent({ error: `The model "${MODEL_NAME}" timed out after ${REQUEST_TIMEOUT_MS / 1000}s.` });
    } else if (cleanReply) {
      logEvent({ category: 'chat', userId: user.userId, action: 'chat_stream', durationMs: Date.now() - started, detail: reqSettings.model });
    }

    sendEvent({ done: true });
  } catch (err) {
    const msg = timeoutAbort.signal.aborted ? `The model "${MODEL_NAME}" timed out.` : formatAdkError(err);
    if (!clientClosed) {
      logEvent({ level: 'error', category: 'chat', userId: user.userId, action: 'chat_stream', durationMs: Date.now() - started, status: 'error', detail: msg });
      sendEvent({ error: msg });
    }
  } finally {
    clearTimeout(timeoutTimer);
    clearInterval(keepaliveTimer);
    finished = true;
    if (!res.writableEnded) res.end();
  }
});

const TranscribeAudioSchema = z.object({
  audioBase64: z.string().min(16, 'Audio clip is empty.').max(12_000_000, 'Audio clip too large (max ~8 MB).'),
  mimeType: z.string().min(5).max(80).default('audio/webm'),
  language: z.string().max(40).optional(),
});

app.post('/voice/transcribe', chatLimiter, async (req, res) => {
  const parsed = TranscribeAudioSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid audio payload.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(400).json({ error: 'GEMINI_API_KEY is missing in .env, so Gemini voice transcription cannot run.' });
  }

  const user = resolveUser(req);
  const started = Date.now();
  const rawBase64 = parsed.data.audioBase64.includes(',')
    ? parsed.data.audioBase64.split(',')[1]
    : parsed.data.audioBase64;
  const baseMime = parsed.data.mimeType.split(';')[0].trim().toLowerCase();
  const allowedMimes = new Set(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg']);
  const mimeType = allowedMimes.has(baseMime) ? baseMime : 'audio/webm';
  const langHint = (parsed.data.language || 'English').trim();

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Transcribe the exact spoken words from this audio accurately into plain text (language hint: ${langHint}). Return ONLY the transcript without quotes or extra commentary. If there is only silence, return an empty string.`,
            },
            { inlineData: { mimeType, data: rawBase64 } },
          ],
        },
      ],
      config: { temperature: 0.1, maxOutputTokens: 512, abortSignal: AbortSignal.timeout(25000) },
    });
    const text = (response?.text || '').trim();
    logEvent({ category: 'voice', userId: user.userId, action: 'transcribe_gemini', durationMs: Date.now() - started, detail: `${mimeType} -> ${text.length} chars` });
    return res.json({ text });
  } catch (err) {
    const msg = formatAdkError(err);
    logEvent({ level: 'error', category: 'voice', userId: user.userId, action: 'transcribe_gemini', durationMs: Date.now() - started, status: 'error', detail: msg });
    return res.status(502).json({ error: msg });
  }
});

// Safe fallback Express error handler (never leaks stack traces or .env secrets)
app.use((err, req, res, _next) => {
  logEvent({ level: 'error', category: 'system', userId: resolveUser(req).userId, action: req.path, status: 'error', detail: err?.message });
  res.status(err?.status || 500).json({ error: 'An internal server error occurred.' });
});

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const server = app.listen(PORT, HOST, () => {
  console.log(`BILLU AI 🐱 open at http://localhost:${PORT}`);
});

async function shutdown() {
  server.close();
  await runner.close();
  closeDb();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
