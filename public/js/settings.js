// Settings module: manages localStorage persistence, live layout application, model catalog & Settings modal.
import { getThemeState, resetThemePrefs, setNightOptions, setThemeChoice, subscribeTheme, toggleNightMode } from './theme.js';
import { authHeaders, confirmDialog, showToast } from './ui.js';

const STORAGE_KEY = 'billu_settings_v1';

export const DEFAULT_SETTINGS = {
  // General
  displayName: 'Soumya',
  language: 'English',
  theme: 'dark', // dark | light | system
  fontSize: 'normal', // small | normal | large
  reduceMotion: false,
  compactMode: false,
  // Model
  model: '', // populated dynamically from /models
  temperature: 0.7,
  responseLength: 'normal', // short | normal | detailed
  // Voice
  enableMic: true,
  readAloud: false,
  voicePack: 'warm_purr',
  systemVoiceIndex: -1,
  voiceSpeed: 1.0,
  // Memory & Privacy
  rememberMemory: true,
  useNotes: true,
  // 3D Scene
  sceneQuality: 'auto', // auto | low | medium | high
  orbitSpeed: 1.0,
  showOrbits: true,
  showLabels: false,
  showAsteroids: true,
};

let currentSettings = loadSettings();
let catalog = { defaultModel: '', models: [] };
let serverHealth = null;
let featureFlags = {};
const listeners = new Set();
const flagListeners = new Set();

export async function loadFeatureFlagsClient() {
  try {
    const res = await fetch('/features', { credentials: 'same-origin' });
    if (res.ok) {
      featureFlags = await res.json();
      for (const fn of flagListeners) fn(featureFlags);
    }
  } catch {}
  return featureFlags;
}

export function getFeatureFlags() {
  return featureFlags;
}

export function subscribeFeatureFlags(fn) {
  flagListeners.add(fn);
  return () => flagListeners.delete(fn);
}

export async function updateFeatureFlagsClient(patch) {
  const res = await fetch('/features', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error('Could not update feature flags.');
  featureFlags = await res.json();
  for (const fn of flagListeners) fn(featureFlags);
  return featureFlags;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

export function getSettings() {
  return currentSettings;
}

export function subscribeSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyVisualSettings(s = currentSettings) {
  document.body.classList.remove('font-small', 'font-normal', 'font-large');
  document.body.classList.add(`font-${s.fontSize || 'normal'}`);
  document.body.classList.toggle('reduce-motion', Boolean(s.reduceMotion));
  document.body.classList.toggle('compact', Boolean(s.compactMode));
}

export function updateSettings(patch) {
  currentSettings = { ...currentSettings, ...patch };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
  applyVisualSettings(currentSettings);
  for (const fn of listeners) fn(currentSettings);
  // Persist synced settings to SQLite asynchronously
  fetch('/settings', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  }).catch(() => {});
}

export function resetSettings() {
  currentSettings = { ...DEFAULT_SETTINGS, model: catalog.defaultModel || '' };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
  resetThemePrefs();
  applyVisualSettings(currentSettings);
  for (const fn of listeners) fn(currentSettings);
}

export async function loadModelCatalog() {
  try {
    const res = await fetch('/models');
    if (res.ok) {
      catalog = await res.json();
      if (!currentSettings.model && catalog.defaultModel) {
        updateSettings({ model: catalog.defaultModel });
      }
    }
  } catch {}
  return catalog;
}

export function setServerHealthSnapshot(health) {
  serverHealth = health;
}

/** Open the multi-section Settings modal drawer. */
export function openSettingsModal({
  onDisplayNameChange,
  onClearAllData,
  onExportAllData,
  onBackupRestored,
  getVoices,
  onTestVoice,
} = {}) {
  const backdrop = document.getElementById('settings-modal');
  const body = document.getElementById('settings-body');
  const tabsBar = document.getElementById('settings-tabs');
  if (!backdrop || !body || !tabsBar) return;

  const sections = [
    { id: 'general', label: 'Appearance' },
    { id: 'model', label: 'Model' },
    { id: 'voice', label: 'Voice' },
    { id: 'privacy', label: 'Memory & Backup' },
    { id: 'scene', label: '3D scene' },
    { id: 'features', label: 'Features' },
    { id: 'about', label: 'About' },
  ];
  let activeSection = 'general';

  function renderTabs() {
    tabsBar.innerHTML = '';
    sections.forEach((sec) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nav-btn ${activeSection === sec.id ? 'active' : ''}`;
      btn.textContent = sec.label;
      btn.onclick = () => {
        activeSection = sec.id;
        renderTabs();
        renderSection();
      };
      tabsBar.appendChild(btn);
    });
  }

  const row = (title, hint, controlEl) => {
    const wrap = document.createElement('div');
    wrap.className = 'setting-row';
    const meta = document.createElement('div');
    meta.className = 'setting-meta';
    const strong = document.createElement('strong');
    strong.textContent = title;
    const small = document.createElement('small');
    small.textContent = hint;
    meta.append(strong, small);
    wrap.append(meta, controlEl);
    return wrap;
  };

  const makeToggle = (checked, label, onChange) => {
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = Boolean(checked);
    inp.setAttribute('aria-label', label);
    inp.style.width = '18px';
    inp.style.height = '18px';
    inp.onchange = () => onChange(inp.checked);
    return inp;
  };

  const makeSelect = (options, value, onChange) => {
    const sel = document.createElement('select');
    sel.className = 'form-select';
    sel.style.width = '185px';
    options.forEach(([val, text]) => {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = text;
      if (String(val) === String(value)) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = () => onChange(sel.value);
    return sel;
  };

  function renderSection() {
    const s = getSettings();
    body.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'settings-grid';

    if (activeSection === 'general') {
      const nameWrap = document.createElement('div');
      nameWrap.style.display = 'flex';
      nameWrap.style.gap = '6px';
      const nameInp = document.createElement('input');
      nameInp.className = 'form-input';
      nameInp.style.width = '150px';
      nameInp.value = s.displayName || '';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'mini-btn';
      saveBtn.textContent = 'Apply';
      saveBtn.onclick = async () => {
        const clean = nameInp.value.trim();
        if (!clean) return showToast('Display name cannot be empty.', 'error');
        updateSettings({ displayName: clean });
        if (onDisplayNameChange) await onDisplayNameChange(clean);
        showToast('Display name updated.', 'success');
      };
      nameWrap.append(nameInp, saveBtn);
      grid.appendChild(row('Display Name', 'Shown in the top badge and used in greetings.', nameWrap));

      const langInp = document.createElement('input');
      langInp.className = 'form-input';
      langInp.style.width = '165px';
      langInp.value = s.language || 'English';
      langInp.onchange = () => updateSettings({ language: langInp.value.trim() || 'English' });
      grid.appendChild(row('Response Language', 'Preferred language for BILLU AI replies.', langInp));

      const ts = getThemeState();
      grid.appendChild(
        row('Theme', 'Choose dark space theme, bright light mode, or follow your OS live.', makeSelect(
          [['dark', 'Dark Space'], ['light', 'Light Mode'], ['system', 'System Auto']],
          ts.prefs.theme,
          (v) => {
            const st = setThemeChoice(v);
            updateSettings({ theme: v });
            const label = v === 'system' ? `System (${st.dataTheme})` : v === 'light' ? 'Light mode' : 'Dark mode';
            showToast(`${label} on`, 'info', 2000);
          }
        ))
      );

      grid.appendChild(
        row('Night Mode', 'Warmer, softer low-blue display on top of Light or Dark.', makeToggle(ts.nightActive, 'Toggle Night Mode', () => {
          const st = toggleNightMode();
          showToast(st.nightActive ? `Night mode: ${st.dataNight}` : 'Night mode off', 'info', 2000);
        }))
      );

      grid.appendChild(
        row('Night Intensity', 'Adjust warmth and brightness reduction level.', makeSelect(
          [['low', 'Low (Subtle)'], ['medium', 'Medium (Balanced)'], ['high', 'High (Deep Amber)']],
          ts.prefs.nightIntensity,
          (v) => {
            const st = setNightOptions({ nightIntensity: v });
            showToast(
              st.nightActive ? `Night mode: ${st.dataNight}` : `Night intensity set to ${st.prefs.nightIntensity} (Night off)`,
              'info',
              2000
            );
          }
        ))
      );

      grid.appendChild(
        row('Night Schedule', 'Automatically turn Night Mode on during evening hours.', makeToggle(ts.prefs.scheduleEnabled, 'Enable Night Mode Schedule', (v) => {
          const st = setNightOptions({ scheduleEnabled: v });
          showToast(v ? `Night schedule active (${st.prefs.scheduleStart} – ${st.prefs.scheduleEnd})` : 'Night schedule disabled', 'info', 2400);
        }))
      );

      const schedTimesWrap = document.createElement('div');
      schedTimesWrap.style.display = 'flex';
      schedTimesWrap.style.alignItems = 'center';
      schedTimesWrap.style.gap = '6px';
      const startInp = document.createElement('input');
      startInp.type = 'time';
      startInp.className = 'form-input';
      startInp.style.width = '110px';
      startInp.value = ts.prefs.scheduleStart || '22:00';
      startInp.setAttribute('aria-label', 'Night schedule start time');
      const toSpan = document.createElement('span');
      toSpan.textContent = 'to';
      toSpan.style.color = 'var(--text-muted)';
      const endInp = document.createElement('input');
      endInp.type = 'time';
      endInp.className = 'form-input';
      endInp.style.width = '110px';
      endInp.value = ts.prefs.scheduleEnd || '06:00';
      endInp.setAttribute('aria-label', 'Night schedule end time');
      const applyScheduleTimes = () => {
        setNightOptions({ scheduleStart: startInp.value || '22:00', scheduleEnd: endInp.value || '06:00' });
        showToast('Night schedule hours updated.', 'info', 1800);
      };
      startInp.onchange = applyScheduleTimes;
      endInp.onchange = applyScheduleTimes;
      schedTimesWrap.append(startInp, toSpan, endInp);
      grid.appendChild(row('Schedule Hours', 'Supports overnight windows (default 22:00 to 06:00).', schedTimesWrap));

      grid.appendChild(
        row('Font Size', 'Adjust chat and panel text size.', makeSelect(
          [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']],
          s.fontSize,
          (v) => updateSettings({ fontSize: v })
        ))
      );
      grid.appendChild(row('Reduce Motion', 'Minimize UI animations and 3D motion.', makeToggle(s.reduceMotion, 'Reduce Motion', (v) => updateSettings({ reduceMotion: v }))));
      grid.appendChild(row('Compact Mode', 'Tighter padding and denser chat layout.', makeToggle(s.compactMode, 'Compact Mode', (v) => updateSettings({ compactMode: v }))));
    }

    if (activeSection === 'model') {
      const modelOptions = (catalog.models || []).map((m) => [m.id, m.label || m.id]);
      if (!modelOptions.length) modelOptions.push([s.model || 'default', s.model || 'Server Default']);
      grid.appendChild(
        row('Active Gemini Model', 'Loaded dynamically from server models.json.', makeSelect(
          modelOptions,
          s.model || catalog.defaultModel,
          (v) => updateSettings({ model: v })
        ))
      );

      const tempWrap = document.createElement('div');
      tempWrap.style.display = 'flex';
      tempWrap.style.alignItems = 'center';
      tempWrap.style.gap = '8px';
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '2';
      slider.step = '0.1';
      slider.value = String(s.temperature);
      const valSpan = document.createElement('span');
      valSpan.textContent = Number(s.temperature).toFixed(1);
      slider.oninput = () => {
        valSpan.textContent = Number(slider.value).toFixed(1);
        updateSettings({ temperature: Number(slider.value) });
      };
      tempWrap.append(slider, valSpan);
      grid.appendChild(row('Temperature', '0.0 = focused & deterministic, 2.0 = very creative.', tempWrap));

      grid.appendChild(
        row('Response Length', 'Controls default answer verbosity.', makeSelect(
          [['short', 'Short (concise)'], ['normal', 'Normal (balanced)'], ['detailed', 'Detailed (step-by-step)']],
          s.responseLength,
          (v) => updateSettings({ responseLength: v })
        ))
      );

      const testWrap = document.createElement('div');
      testWrap.style.display = 'flex';
      testWrap.style.alignItems = 'center';
      testWrap.style.gap = '8px';
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'pill-btn';
      testBtn.textContent = 'Test connection';
      const testResult = document.createElement('span');
      testResult.style.fontSize = '12px';
      testBtn.onclick = async () => {
        testBtn.disabled = true;
        testResult.textContent = 'Testing...';
        try {
          const res = await fetch('/chat/test', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ model: getSettings().model }),
          });
          const data = await res.json();
          if (res.ok && data.ok) {
            testResult.style.color = 'var(--ok)';
            testResult.textContent = `Connected (${data.model}, ${data.latencyMs}ms)`;
            showToast(`Model "${data.model}" is ready!`, 'success');
          } else {
            testResult.style.color = 'var(--danger)';
            testResult.textContent = data.error || 'Connection failed.';
            showToast(data.error || 'Model test failed.', 'error');
          }
        } catch {
          testResult.style.color = 'var(--danger)';
          testResult.textContent = 'Server unreachable.';
          showToast('Cannot reach BILLU AI server.', 'error');
        } finally {
          testBtn.disabled = false;
        }
      };
      testWrap.append(testBtn, testResult);
      grid.appendChild(row('Connection Check', 'Verify GEMINI_API_KEY and selected model.', testWrap));
    }

    if (activeSection === 'voice') {
      grid.appendChild(row('Enable Microphone', 'Allow speech-to-text microphone input.', makeToggle(s.enableMic, 'Enable Microphone', (v) => updateSettings({ enableMic: v }))));
      grid.appendChild(row('Read Replies Aloud', 'Automatically speak assistant replies using speechSynthesis.', makeToggle(s.readAloud, 'Read Replies Aloud', (v) => updateSettings({ readAloud: v }))));
      grid.appendChild(
        row('Voice Pack Style', 'Tone & pitch preset for BILLU AI.', makeSelect(
          [
            ['warm_purr', '🐱 Warm Purr'],
            ['crisp_tutor', '🎓 Crisp Tutor'],
            ['playful_kit', '✨ Playful Kit'],
            ['deep_mentor', '🌌 Calm Mentor'],
          ],
          s.voicePack,
          (v) => updateSettings({ voicePack: v })
        ))
      );

      const voices = getVoices ? getVoices() : [];
      const voiceOpts = [['-1', 'Default Browser Voice'], ...voices.map((v, idx) => [String(idx), `${v.name} (${v.lang})`])];
      grid.appendChild(
        row('System Voice', 'Choose an installed browser speech voice.', makeSelect(
          voiceOpts,
          String(s.systemVoiceIndex),
          (v) => updateSettings({ systemVoiceIndex: Number(v) })
        ))
      );

      const spdWrap = document.createElement('div');
      spdWrap.style.display = 'flex';
      spdWrap.style.alignItems = 'center';
      spdWrap.style.gap = '8px';
      const spd = document.createElement('input');
      spd.type = 'range';
      spd.min = '0.6';
      spd.max = '1.6';
      spd.step = '0.05';
      spd.value = String(s.voiceSpeed);
      const spdVal = document.createElement('span');
      spdVal.textContent = `${Number(s.voiceSpeed).toFixed(2)}x`;
      spd.oninput = () => {
        spdVal.textContent = `${Number(spd.value).toFixed(2)}x`;
        updateSettings({ voiceSpeed: Number(spd.value) });
      };
      spdWrap.append(spd, spdVal);
      grid.appendChild(row('Speech Speed', 'Adjust speechSynthesis playback speed.', spdWrap));

      const tvBtn = document.createElement('button');
      tvBtn.type = 'button';
      tvBtn.className = 'pill-btn';
      tvBtn.textContent = 'Test Voice';
      tvBtn.onclick = () => onTestVoice && onTestVoice();
      grid.appendChild(row('Preview Voice', 'Hear the active voice settings right now.', tvBtn));
    }

    if (activeSection === 'privacy') {
      grid.appendChild(row('Remember Things About Me', 'Allow BILLU AI to save or update SQLite memory.', makeToggle(s.rememberMemory, 'Remember Things About Me', (v) => updateSettings({ rememberMemory: v }))));
      grid.appendChild(row('Use My Notes in Answers', 'Allow searching knowledge/ notes for relevant answers.', makeToggle(s.useNotes, 'Use My Notes in Answers', (v) => updateSettings({ useNotes: v }))));

      const zipBtn = document.createElement('button');
      zipBtn.type = 'button';
      zipBtn.className = 'pill-btn';
      zipBtn.textContent = 'Download Backup (.zip)';
      zipBtn.onclick = () => {
        window.location.href = '/backup/export';
        showToast('Downloading full ZIP backup...', 'success', 2500);
      };
      grid.appendChild(row('Full ZIP Backup', 'Download SQLite data, notes, features, and workspace files as .zip.', zipBtn));

      const restoreWrap = document.createElement('div');
      const restoreInput = document.createElement('input');
      restoreInput.type = 'file';
      restoreInput.accept = '.zip,application/zip';
      restoreInput.className = 'hidden';
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'pill-btn';
      restoreBtn.textContent = 'Import Backup (.zip)';
      restoreBtn.onclick = () => restoreInput.click();
      restoreInput.onchange = async (e) => {
        const file = e.target.files?.[0];
        restoreInput.value = '';
        if (!file) return;
        const ok = await confirmDialog({
          title: 'Restore From ZIP Backup',
          message: `Restore data from "${file.name}"? Existing notes/fields with the same names will be overwritten.`,
          confirmLabel: 'Restore Backup',
          danger: true,
        });
        if (!ok) return;
        try {
          const base64 = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => {
              const sRes = String(r.result || '');
              resolve(sRes.includes(',') ? sRes.split(',')[1] : sRes);
            };
            r.onerror = reject;
            r.readAsDataURL(file);
          });
          const res = await fetch('/backup/import', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ zipBase64: base64, confirm: true }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Backup restore failed.');
          showToast(`Restored: ${data.summary.chatsRestored} chats, ${data.summary.notesRestored} notes.`, 'success', 4000);
          await loadFeatureFlagsClient();
          if (onBackupRestored) await onBackupRestored();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
      restoreWrap.append(restoreInput, restoreBtn);
      grid.appendChild(row('Restore Backup', 'Import a previously exported BILLU AI .zip backup.', restoreWrap));

      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'pill-btn';
      expBtn.textContent = 'Export JSON bundle';
      expBtn.onclick = () => onExportAllData && onExportAllData();
      grid.appendChild(row('Export All Data (.json)', 'Download profile, saved chats, and settings JSON.', expBtn));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'stop-btn';
      delBtn.textContent = 'Delete all data';
      delBtn.onclick = async () => {
        const ok = await confirmDialog({
          title: 'Delete All Data',
          message: 'This clears your remembered profile memory and all saved chats. Knowledge folder files are preserved. Continue?',
          confirmLabel: 'Delete Everything',
          danger: true,
        });
        if (!ok) return;
        if (onClearAllData) await onClearAllData();
        renderSection();
      };
      grid.appendChild(row('Delete All Data', 'Wipes remembered profile & chat history after confirmation.', delBtn));
    }

    if (activeSection === 'features') {
      const flagDefs = [
        ['memory', 'Memory Panel', 'Show the editable What BILLU Remembers panel.'],
        ['knowledgeNotes', 'Knowledge Notes', 'Show the Knowledge Notes manager and search.'],
        ['solar3d', '3D Solar System', 'Show Explore 3D Solar tab and animated background planets.'],
        ['voice', 'Voice (Mic & Read-Aloud)', 'Enable microphone speech input and speaker read-aloud.'],
        ['attachments', 'File Attachments (+)', 'Allow attaching documents, PDFs, and images in chat.'],
        ['multiChat', 'Saved Multi-Chat History', 'Save, rename, search, and export multiple conversations.'],
        ['backupRestore', 'ZIP Backup & Restore', 'Enable exporting and restoring .zip backups.'],
        ['logging', 'Operational Logging', 'Record tool calls, errors, and request timings in SQLite logs.'],
      ];
      const flags = getFeatureFlags();
      flagDefs.forEach(([key, title, desc]) => {
        grid.appendChild(
          row(title, desc, makeToggle(flags[key] !== false, title, async (checked) => {
            try {
              await updateFeatureFlagsClient({ [key]: checked });
              showToast(`${title} ${checked ? 'enabled' : 'disabled'}.`, 'info', 2000);
            } catch (err) {
              showToast(err.message, 'error');
            }
          }))
        );
      });
    }

    if (activeSection === 'scene') {
      grid.appendChild(
        row('3D Quality', 'Auto scales down stars/asteroids automatically on slow devices.', makeSelect(
          [['auto', 'Auto (Adaptive)'], ['low', 'Low (Battery Saver)'], ['medium', 'Medium'], ['high', 'High']],
          s.sceneQuality,
          (v) => updateSettings({ sceneQuality: v })
        ))
      );

      const spdWrap = document.createElement('div');
      spdWrap.style.display = 'flex';
      spdWrap.style.alignItems = 'center';
      spdWrap.style.gap = '8px';
      const spd = document.createElement('input');
      spd.type = 'range';
      spd.min = '0';
      spd.max = '3';
      spd.step = '0.1';
      spd.value = String(s.orbitSpeed);
      const val = document.createElement('span');
      val.textContent = `${Number(s.orbitSpeed).toFixed(1)}x`;
      spd.oninput = () => {
        val.textContent = `${Number(spd.value).toFixed(1)}x`;
        updateSettings({ orbitSpeed: Number(spd.value) });
      };
      spdWrap.append(spd, val);
      grid.appendChild(row('Orbit Speed', 'Control how fast planets revolve around the Sun.', spdWrap));

      grid.appendChild(row('Show Orbit Lines', 'Toggle circular orbital path rings.', makeToggle(s.showOrbits, 'Show Orbit Lines', (v) => updateSettings({ showOrbits: v }))));
      grid.appendChild(row('Show Planet Labels', 'Display clickable planet name tags over the 3D view.', makeToggle(s.showLabels, 'Show Planet Labels', (v) => updateSettings({ showLabels: v }))));
      grid.appendChild(row('Show Asteroid Belt', 'Toggle asteroids orbiting between Mars and Jupiter.', makeToggle(s.showAsteroids, 'Show Asteroid Belt', (v) => updateSettings({ showAsteroids: v }))));
    }

    if (activeSection === 'about') {
      const ver = serverHealth?.version || '1.0.0';
      const activeModel = s.model || serverHealth?.model || 'Loading...';
      const notesCnt = serverHealth?.knowledgeFiles ?? 0;

      const infoCard = document.createElement('div');
      infoCard.className = 'mem-item';
      infoCard.innerHTML = '';
      const lines = [
        `App: BILLU AI 🐱 v${ver}`,
        `Storage Engine: ${serverHealth?.storage || 'sqlite'} (data/billu.db)`,
        `Active Model: ${activeModel}`,
        `Knowledge Notes: ${notesCnt} file(s)`,
        `API Key Configured: ${serverHealth?.apiKeyConfigured ? 'Yes' : 'Unknown / Missing'}`,
      ];
      lines.forEach((txt) => {
        const d = document.createElement('div');
        d.style.marginBottom = '4px';
        d.textContent = txt;
        infoCard.appendChild(d);
      });
      grid.appendChild(infoCard);

      const readmeLink = document.createElement('a');
      readmeLink.href = '/readme';
      readmeLink.target = '_blank';
      readmeLink.rel = 'noopener noreferrer';
      readmeLink.className = 'pill-btn';
      readmeLink.textContent = 'Open README.md';
      grid.appendChild(row('Documentation', 'View setup steps, architecture, and all 200 tools.', readmeLink));
    }

    body.appendChild(grid);
  }

  document.getElementById('settings-reset-btn').onclick = async () => {
    const ok = await confirmDialog({
      title: 'Reset Settings',
      message: 'Restore all Settings preferences to defaults?',
      confirmLabel: 'Reset Defaults',
    });
    if (!ok) return;
    resetSettings();
    renderSection();
    showToast('Settings restored to defaults.', 'success');
  };

  renderTabs();
  renderSection();
  backdrop.classList.remove('hidden');

  if (backdrop._themeUnsub) backdrop._themeUnsub();
  backdrop._themeUnsub = subscribeTheme(() => {
    if (!backdrop.classList.contains('hidden') && activeSection === 'general') {
      renderSection();
    }
  });
}

export function closeSettingsModal() {
  const backdrop = document.getElementById('settings-modal');
  if (backdrop?._themeUnsub) {
    backdrop._themeUnsub();
    backdrop._themeUnsub = null;
  }
  backdrop?.classList.add('hidden');
}
