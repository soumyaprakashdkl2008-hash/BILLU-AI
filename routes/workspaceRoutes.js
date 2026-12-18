import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { resolveUser } from '../auth.js';
import { FeatureFlagsSchema, loadFeatureFlags, saveFeatureFlags } from '../config/features.js';
import { exportBackupZip, importBackupZip } from '../db/backup.js';
import {
  dbCreateChat,
  dbDeleteChat,
  dbDeleteNoteMeta,
  dbDeleteUniverseItem,
  dbGetChatMessages,
  dbGetUserSettings,
  dbListChats,
  dbListUniverseItems,
  dbRenameChat,
  dbSetUserSettings,
  dbUpsertNoteMeta,
  dbUpsertUniverseItem,
} from '../db/database.js';
import { runMigration } from '../db/migrate.js';
import { DEFAULT_KNOWLEDGE_DIR, listKnowledgeFiles, searchKnowledge } from '../knowledge.js';
import { validatePublicHttpUrl } from '../tools/web.js';
import { clearLogs, logEvent, queryLogs } from '../logger.js';
import {
  clearProfileCache,
  createEmptyProfile,
  deleteProfileField,
  loadProfile,
  saveProfile,
  updateProfileField,
} from '../memory.js';
import { syncProfileToSupabase } from '../supabase.js';

const router = express.Router();

function resolveKnowledgeNotePath(filename) {
  const base = path.basename(String(filename || '').trim());
  if (!base || base === '.' || base === '..') throw new Error('Invalid note filename.');
  if (!/\.(txt|md)$/i.test(base)) throw new Error('Only .txt and .md files are supported in Knowledge Notes.');
  return { base, fullPath: path.join(DEFAULT_KNOWLEDGE_DIR, base) };
}

function requireAdmin(req, res, next) {
  const user = resolveUser(req);
  if (!user.authenticated || user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required to view or clear operational logs.' });
  }
  req.authUser = user;
  return next();
}

// ---------- FEATURE FLAGS ----------
router.get('/features', (_req, res) => {
  res.json(loadFeatureFlags());
});

router.put('/features', (req, res) => {
  const parsed = FeatureFlagsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid feature flags payload.' });
  const updated = saveFeatureFlags(parsed.data);
  logEvent({ category: 'system', userId: resolveUser(req).userId, action: 'update_features' });
  res.json(updated);
});

// ---------- USER SETTINGS SYNC (SQLite) ----------
router.get('/settings', (req, res) => {
  const user = resolveUser(req);
  res.json(dbGetUserSettings(user.userId));
});

router.put('/settings', (req, res) => {
  const parsed = z.record(z.string().max(60), z.any()).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid settings object.' });
  const user = resolveUser(req);
  const updated = dbSetUserSettings(user.userId, parsed.data);
  res.json(updated);
});

// ---------- PROFILE & MEMORY CRUD (SQLite) ----------
router.get('/profile', (req, res) => {
  const user = resolveUser(req);
  res.json(loadProfile(user.userId));
});

router.put('/profile/field', async (req, res) => {
  const parsed = z.object({
    key: z.string().trim().min(1).max(50),
    value: z.string().max(2000),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid field payload.' });

  const user = resolveUser(req);
  await updateProfileField(user.userId, parsed.data.key, parsed.data.value);
  const latest = loadProfile(user.userId);
  if (user.supabaseAccessToken) void syncProfileToSupabase(user.userId, latest, user.supabaseAccessToken);
  logEvent({ category: 'memory', userId: user.userId, action: 'update_profile_field', detail: parsed.data.key });
  res.json({ ok: true, profile: latest });
});

router.delete('/profile/field/:key', async (req, res) => {
  const confirm = req.body?.confirm === true || req.query.confirm === 'true';
  if (!confirm) return res.status(400).json({ confirmationRequired: true, error: 'Confirm deletion first.' });

  const user = resolveUser(req);
  const key = decodeURIComponent(req.params.key || '').trim();
  if (!key) return res.status(400).json({ error: 'Field key is required.' });
  await deleteProfileField(user.userId, key);
  const latest = loadProfile(user.userId);
  if (user.supabaseAccessToken) void syncProfileToSupabase(user.userId, latest, user.supabaseAccessToken);
  logEvent({ category: 'memory', userId: user.userId, action: 'delete_profile_field', detail: key });
  res.json({ ok: true, profile: latest });
});

router.post('/profile/clear', async (req, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({ confirmationRequired: true, error: 'Explicit confirmation required to clear all memory.' });
  }
  const user = resolveUser(req);
  const existing = loadProfile(user.userId);
  const cleared = createEmptyProfile();
  if (existing.account_provider) cleared.account_provider = existing.account_provider;
  await saveProfile(user.userId, cleared);
  clearProfileCache();
  if (user.supabaseAccessToken) void syncProfileToSupabase(user.userId, cleared, user.supabaseAccessToken);
  logEvent({ category: 'memory', userId: user.userId, action: 'clear_profile' });
  res.json({ ok: true, profile: cleared });
});

// ---------- KNOWLEDGE NOTES CRUD + SQLITE METADATA ----------
router.get('/knowledge', (_req, res) => {
  const knowledgeDir = DEFAULT_KNOWLEDGE_DIR;
  const fullPaths = listKnowledgeFiles(knowledgeDir);
  const details = fullPaths.map((full) => {
    const name = path.relative(knowledgeDir, full).replace(/\\/g, '/');
    const st = fs.statSync(full);
    const meta = { name, sizeBytes: st.size, modifiedAt: st.mtime.toISOString() };
    dbUpsertNoteMeta(meta);
    return meta;
  }).sort((a, b) => a.name.localeCompare(b.name));
  res.json({ files: details.map((d) => d.name), details });
});

router.get('/knowledge/file', (req, res) => {
  try {
    const { base, fullPath } = resolveKnowledgeNotePath(req.query.name);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: `Note "${base}" not found.` });
    const st = fs.statSync(fullPath);
    const content = fs.readFileSync(fullPath, 'utf-8');
    res.json({ name: base, sizeBytes: st.size, modifiedAt: st.mtime.toISOString(), content });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/knowledge/upload', async (req, res) => {
  const parsed = z.object({
    filename: z.string().min(1).max(140),
    content: z.string().min(1, 'Note content cannot be empty.'),
    confirm: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid note upload.' });

  try {
    const { base, fullPath } = resolveKnowledgeNotePath(parsed.data.filename);
    if (Buffer.byteLength(parsed.data.content, 'utf-8') > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Note file exceeds 2 MB limit.' });
    }
    if (fs.existsSync(fullPath) && parsed.data.confirm !== true) {
      return res.status(409).json({
        confirmationRequired: true,
        error: `A note named "${base}" already exists. Confirm overwrite to replace it.`,
      });
    }
    await fs.promises.mkdir(DEFAULT_KNOWLEDGE_DIR, { recursive: true });
    await fs.promises.writeFile(fullPath, parsed.data.content, 'utf-8');
    const st = fs.statSync(fullPath);
    const checksum = crypto.createHash('sha256').update(parsed.data.content).digest('hex').slice(0, 16);
    const meta = { name: base, sizeBytes: st.size, modifiedAt: st.mtime.toISOString(), checksum };
    dbUpsertNoteMeta(meta);
    logEvent({ category: 'notes', userId: resolveUser(req).userId, action: 'upload_note', detail: base });
    res.json({ ok: true, file: meta });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/knowledge/rename', async (req, res) => {
  const parsed = z.object({
    oldName: z.string().min(1).max(140),
    newName: z.string().min(1).max(140),
    confirm: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid rename request.' });

  try {
    const src = resolveKnowledgeNotePath(parsed.data.oldName);
    const dst = resolveKnowledgeNotePath(parsed.data.newName);
    if (!fs.existsSync(src.fullPath)) return res.status(404).json({ error: `Note "${src.base}" not found.` });
    if (fs.existsSync(dst.fullPath) && src.base !== dst.base && parsed.data.confirm !== true) {
      return res.status(409).json({ confirmationRequired: true, error: `Note "${dst.base}" already exists.` });
    }
    await fs.promises.rename(src.fullPath, dst.fullPath);
    dbDeleteNoteMeta(src.base);
    const st = fs.statSync(dst.fullPath);
    dbUpsertNoteMeta({ name: dst.base, sizeBytes: st.size, modifiedAt: st.mtime.toISOString() });
    res.json({ ok: true, oldName: src.base, newName: dst.base });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/knowledge/file', async (req, res) => {
  try {
    const name = req.body?.name || req.query.name;
    const confirm = req.body?.confirm === true || req.query.confirm === 'true';
    if (!confirm) return res.status(400).json({ confirmationRequired: true, error: 'Explicit confirmation required to delete note.' });

    const { base, fullPath } = resolveKnowledgeNotePath(name);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: `Note "${base}" not found.` });
    await fs.promises.unlink(fullPath);
    dbDeleteNoteMeta(base);
    logEvent({ category: 'notes', userId: resolveUser(req).userId, action: 'delete_note', detail: base });
    res.json({ ok: true, deleted: base });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- SQLITE CHATS & MESSAGES ----------
router.get('/chats', (req, res) => {
  const user = resolveUser(req);
  res.json({ chats: dbListChats(user.userId) });
});

router.post('/chats', (req, res) => {
  const parsed = z.object({ id: z.string().max(80).optional(), title: z.string().max(80).optional() }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid chat request.' });
  const user = resolveUser(req);
  const created = dbCreateChat(user.userId, parsed.data);
  res.status(201).json({ chat: created });
});

router.patch('/chats/:id', (req, res) => {
  const parsed = z.object({ title: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid chat title required.' });
  const user = resolveUser(req);
  const ok = dbRenameChat(user.userId, req.params.id, parsed.data.title);
  if (!ok) return res.status(404).json({ error: 'Chat not found.' });
  res.json({ ok: true });
});

router.delete('/chats/:id', (req, res) => {
  const confirm = req.body?.confirm === true || req.query.confirm === 'true';
  if (!confirm) return res.status(400).json({ confirmationRequired: true, error: 'Confirm deleting chat first.' });
  const user = resolveUser(req);
  const ok = dbDeleteChat(user.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Chat not found.' });
  res.json({ ok: true });
});

router.get('/chats/:id/messages', (req, res) => {
  const user = resolveUser(req);
  res.json({ messages: dbGetChatMessages(user.userId, req.params.id) });
});

router.post('/chats/import', (req, res) => {
  const parsed = z.object({ chats: z.array(z.any()).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid chats import payload.' });
  const user = resolveUser(req);
  const report = runMigration({ chatsJson: { userId: user.userId, chats: parsed.data.chats } });
  res.json({ ok: true, ...report });
});

// ---------- BACKUP & RESTORE (ZIP) ----------
router.get('/backup/export', (req, res) => {
  const flags = loadFeatureFlags();
  if (flags.backupRestore === false) return res.status(403).json({ error: 'Backup & restore is turned off in Settings -> Features.' });
  const user = resolveUser(req);
  const zipBuf = exportBackupZip(user.userId);
  const dateStamp = new Date().toISOString().slice(0, 10);
  logEvent({ category: 'system', userId: user.userId, action: 'backup_export', detail: `${zipBuf.length} bytes` });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="billu-ai-backup-${dateStamp}.zip"`);
  res.send(zipBuf);
});

router.post('/backup/import', (req, res) => {
  const flags = loadFeatureFlags();
  if (flags.backupRestore === false) return res.status(403).json({ error: 'Backup & restore is turned off in Settings -> Features.' });
  const parsed = z.object({
    zipBase64: z.string().min(20),
    confirm: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid base64 ZIP backup payload required.' });
  if (parsed.data.confirm !== true) {
    return res.status(400).json({ confirmationRequired: true, error: 'Explicit confirmation required to restore backup.' });
  }
  const user = resolveUser(req);
  try {
    const buf = Buffer.from(parsed.data.zipBase64, 'base64');
    const summary = importBackupZip(user.userId, buf, { confirm: true });
    logEvent({ category: 'system', userId: user.userId, action: 'backup_import', detail: JSON.stringify(summary) });
    res.json({ ok: true, summary });
  } catch (err) {
    logEvent({ level: 'error', category: 'system', userId: user.userId, action: 'backup_import', status: 'error', detail: err.message });
    res.status(400).json({ error: err.message });
  }
});

// ---------- ADMIN-ONLY OPERATIONAL LOGS ----------
router.get('/admin/logs', requireAdmin, (req, res) => {
  const level = typeof req.query.level === 'string' ? req.query.level.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const limit = Number(req.query.limit) || 100;
  res.json(queryLogs({ level, category, limit }));
});

router.delete('/admin/logs', requireAdmin, (req, res) => {
  if (req.body?.confirm !== true && req.query.confirm === 'true') {
    return res.status(400).json({ confirmationRequired: true, error: 'Confirm clearing logs first.' });
  }
  clearLogs();
  res.json({ ok: true });
});

// ---------- UNIVERSE PLANET WORKSPACE DATA (SQLite) ----------
const ALLOWED_UNIVERSE_KINDS = new Set([
  'earth_subject',
  'earth_flashcard',
  'earth_note',
  'mars_project',
  'mars_task',
  'jupiter_link',
  'saturn_memory',
  'neptune_idea',
  'activity',
]);

router.get('/universe/overview', (req, res) => {
  const user = resolveUser(req);
  const allItems = dbListUniverseItems(user.userId);
  const profile = loadProfile(user.userId);
  const profileFieldCount = Object.entries(profile).filter(
    ([k, v]) => k !== 'account_provider' && String(v ?? '').trim() !== ''
  ).length;
  const notesCount = listKnowledgeFiles(DEFAULT_KNOWLEDGE_DIR).length;
  const tasks = allItems.filter((i) => i.kind === 'mars_task');
  const openTasks = tasks.filter((t) => t.data?.status !== 'done').length;
  const projects = allItems.filter((i) => i.kind === 'mars_project');
  const subjects = allItems.filter((i) => i.kind === 'earth_subject');
  const flashcards = allItems.filter((i) => i.kind === 'earth_flashcard');
  const nowIso = new Date().toISOString();
  const flashcardsDue = flashcards.filter((c) => !c.data?.nextReviewAt || c.data.nextReviewAt <= nowIso).length;
  const avgStudyProgress = subjects.length
    ? Math.round(subjects.reduce((acc, s) => acc + Math.max(0, Math.min(100, Number(s.data?.progressPct || 0))), 0) / subjects.length)
    : 0;
  const memories = allItems.filter((i) => i.kind === 'saturn_memory');
  const ideas = allItems.filter((i) => i.kind === 'neptune_idea');
  const links = allItems.filter((i) => i.kind === 'jupiter_link');
  const activities = allItems.filter((i) => i.kind === 'activity').slice(0, 15);
  const recentPlanets = Array.from(new Set(activities.map((a) => a.data?.planetId).filter(Boolean))).slice(0, 7);

  res.json({
    activeWorkspaces: 7,
    stats: {
      subjectsCount: subjects.length,
      flashcardsCount: flashcards.length,
      flashcardsDue,
      avgStudyProgress,
      projectsCount: projects.length,
      openTasks,
      totalTasks: tasks.length,
      memoriesCount: profileFieldCount + memories.length,
      notesCount,
      researchLinksCount: links.length,
      ideasCount: ideas.length,
    },
    recentPlanets,
    recentActivities: activities.slice(0, 10),
  });
});

router.get('/universe/items', (req, res) => {
  const user = resolveUser(req);
  const kind = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';
  if (kind && !ALLOWED_UNIVERSE_KINDS.has(kind)) {
    return res.status(400).json({ error: 'Unknown universe item kind.' });
  }
  res.json({ items: dbListUniverseItems(user.userId, kind || undefined) });
});

router.post('/universe/items', (req, res) => {
  const parsed = z.object({
    id: z.string().max(80).optional(),
    kind: z.string().refine((v) => ALLOWED_UNIVERSE_KINDS.has(v), 'Unsupported workspace item type.'),
    title: z.string().max(180).default(''),
    data: z.record(z.string().max(60), z.any()).default({}),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workspace item.' });

  const user = resolveUser(req);
  const saved = dbUpsertUniverseItem(user.userId, parsed.data);
  if (parsed.data.kind !== 'activity') {
    logEvent({ category: 'workspace', userId: user.userId, action: `save_${parsed.data.kind}`, detail: parsed.data.title });
  }
  res.status(201).json({ item: saved });
});

router.delete('/universe/items/:id', (req, res) => {
  const confirm = req.body?.confirm === true || req.query.confirm === 'true';
  if (!confirm) return res.status(400).json({ confirmationRequired: true, error: 'Explicit confirmation required to delete item.' });
  const user = resolveUser(req);
  const ok = dbDeleteUniverseItem(user.userId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'Workspace item not found.' });
  res.json({ ok: true });
});

router.post('/universe/research', async (req, res) => {
  const parsed = z.object({
    query: z.string().trim().min(2, 'Enter at least 2 characters to research.').max(300),
    includeWeb: z.boolean().default(true),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid research query.' });

  const { query, includeWeb } = parsed.data;
  const notesResult = searchKnowledge(query, { maxResults: 5 });
  const noteSources = (notesResult.matches || []).map((m) => ({
    sourceType: 'notes',
    title: m.file,
    snippet: m.excerpt,
    url: '',
    score: m.score,
  }));

  let webSources = [];
  let webStatus = includeWeb ? 'ok' : 'disabled';
  if (includeWeb) {
    try {
      const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
      const resp = await fetch(apiUrl, { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const ddg = await resp.json();
      if (ddg.AbstractText && ddg.AbstractURL) {
        try {
          const safe = validatePublicHttpUrl(ddg.AbstractURL);
          webSources.push({
            sourceType: 'web',
            title: ddg.Heading || ddg.AbstractSource || query,
            snippet: ddg.AbstractText.slice(0, 550),
            url: safe,
          });
        } catch {}
      }
      const related = (ddg.RelatedTopics || []).flatMap((t) => (t.Topics ? t.Topics : [t]));
      for (const item of related) {
        if (webSources.length >= 6) break;
        if (!item?.Text || !item?.FirstURL) continue;
        try {
          const safe = validatePublicHttpUrl(item.FirstURL);
          webSources.push({
            sourceType: 'web',
            title: item.Text.split(' - ')[0].slice(0, 120),
            snippet: item.Text.slice(0, 320),
            url: safe,
          });
        } catch {}
      }
      if (!webSources.length) webStatus = 'no_results';
    } catch (err) {
      webStatus = `unavailable: ${err.message}`;
    }
  }

  res.json({
    query,
    noteSources,
    webSources,
    webStatus,
  });
});

// ---------- LOCAL & LAN SHARE LINKS ----------
export function getShareLinks(port = process.env.PORT || 3000) {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const entry of list || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const isVirtual = /vmware|virtualbox|vbox|warp|tailscale|docker|vethernet/i.test(name);
      candidates.push({ name, address: entry.address, isVirtual });
    }
  }
  candidates.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
  const lanUrls = candidates.map((c) => ({
    label: c.name,
    url: `http://${c.address}:${port}`,
    isVirtual: c.isVirtual,
  }));
  return {
    port: Number(port),
    localUrl: `http://localhost:${port}`,
    lanUrls,
    primaryLanUrl: lanUrls.find((l) => !l.isVirtual)?.url || lanUrls[0]?.url || '',
  };
}

router.get('/share/info', (req, res) => {
  const hostPort = Number(String(req.get('host') || '').split(':')[1]) || process.env.PORT || 3000;
  res.json(getShareLinks(hostPort));
});

export default router;
