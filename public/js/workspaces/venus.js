// Venus: Personal Intelligence Center — personal profile, interests, goals, learning preferences & AI behavior controls.
import { getSettings, updateSettings } from '../settings.js';
import { cycleThemeChoice } from '../theme.js';
import { authHeaders, confirmDialog, showToast } from '../ui.js';
import { getCustomBehavior, mountPlanetChat, setCustomBehavior } from './aiClient.js';

const PROFILE_FIELDS = [
  ['name', 'Display / Greeting Name', 'e.g. Soumya'],
  ['interests', 'Interests & Focus Areas', 'e.g. Data Science, Machine Learning, Astronomy'],
  ['goals', 'Personal & Study Goals', 'e.g. Ace Dec 2026 exams, build portfolio projects'],
  ['learningStyle', 'Learning Style', 'e.g. Simple intuition, visual analogies, Python examples'],
  ['language', 'Preferred Language', 'e.g. English / Hindi / Odia'],
  ['currentProjects', 'Current Projects', 'e.g. BILLU AI 3D Universe'],
];

export async function mountVenusWorkspace(planet, container, opts = {}) {
  container.innerHTML = '';

  const grid = document.createElement('div');
  grid.className = 'pw-grid venus-grid';

  // Left card: Profile Memory & Personalization
  const profCard = document.createElement('section');
  profCard.className = 'pw-card venus-card';
  const head = document.createElement('div');
  head.className = 'pw-card-head';
  head.innerHTML = '<h4>💖 Personal Profile &amp; Preferences</h4>';
  const rememberToggleWrap = document.createElement('label');
  rememberToggleWrap.className = 'pw-inline-toggle';
  const remChk = document.createElement('input');
  remChk.type = 'checkbox';
  remChk.checked = getSettings().rememberMemory !== false;
  remChk.onchange = () => {
    updateSettings({ rememberMemory: remChk.checked });
    showToast(`Remember things about me: ${remChk.checked ? 'ON' : 'OFF'}`, 'info');
  };
  rememberToggleWrap.append(remChk, document.createTextNode(' Remember about me'));
  head.appendChild(rememberToggleWrap);

  const fieldsList = document.createElement('div');
  fieldsList.className = 'pw-field-stack';

  async function loadProfileFields() {
    fieldsList.innerHTML = '<div class="state-box">Loading your saved preferences...</div>';
    try {
      const res = await fetch('/profile', { headers: authHeaders() });
      const profile = res.ok ? await res.json() : {};
      fieldsList.innerHTML = '';
      PROFILE_FIELDS.forEach(([key, label, placeholder]) => {
        const row = document.createElement('div');
        row.className = 'pw-pref-row';
        const lbl = document.createElement('label');
        lbl.textContent = label;
        const ctrl = document.createElement('div');
        ctrl.className = 'pw-pref-ctrl';
        const inp = document.createElement('input');
        inp.className = 'form-input';
        inp.value = String(profile[key] || '');
        inp.placeholder = placeholder;
        inp.setAttribute('aria-label', label);

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'mini-btn';
        saveBtn.textContent = 'Save';
        saveBtn.onclick = async () => {
          const r = await fetch('/profile/field', {
            method: 'PUT',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ key, value: inp.value.trim() }),
          });
          if (!r.ok) return showToast('Could not save preference.', 'error');
          if (key === 'name' && inp.value.trim()) updateSettings({ displayName: inp.value.trim() });
          if (key === 'language' && inp.value.trim()) updateSettings({ language: inp.value.trim() });
          opts.onProfileSync?.();
          showToast(`Saved ${label}!`, 'success', 1800);
        };

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mini-btn danger';
        delBtn.textContent = 'Clear';
        delBtn.onclick = async () => {
          const ok = await confirmDialog({
            title: 'Clear Preference',
            message: `Remove your saved "${label}" from memory?`,
            confirmLabel: 'Clear',
            danger: true,
          });
          if (!ok) return;
          const r = await fetch(`/profile/field/${encodeURIComponent(key)}?confirm=true`, {
            method: 'DELETE',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ confirm: true }),
          });
          if (r.ok) {
            inp.value = '';
            opts.onProfileSync?.();
            showToast(`Cleared ${label}.`, 'info');
          }
        };

        ctrl.append(inp, saveBtn, delBtn);
        row.append(lbl, ctrl);
        fieldsList.appendChild(row);
      });
    } catch {
      fieldsList.innerHTML = '<div class="state-box err">Could not load profile from server.</div>';
    }
  }

  profCard.append(head, fieldsList);
  loadProfileFields();

  // Right top card: Custom AI Behavior Controls + shortcuts
  const behaviorCard = document.createElement('section');
  behaviorCard.className = 'pw-card venus-card';
  const beh = getCustomBehavior();
  const s = getSettings();

  const behHead = document.createElement('div');
  behHead.className = 'pw-card-head';
  behHead.innerHTML = '<h4>🎛️ Custom AI Behavior</h4><span class="pw-pill-tag">Applied Live</span>';

  const makeSelect = (label, options, initial, onChange) => {
    const wrap = document.createElement('div');
    wrap.className = 'pw-pref-row';
    const l = document.createElement('label');
    l.textContent = label;
    const sel = document.createElement('select');
    sel.className = 'form-select';
    options.forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v; o.textContent = t;
      if (v === initial) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = () => onChange(sel.value);
    wrap.append(l, sel);
    return wrap;
  };

  const shortcutRow = document.createElement('div');
  shortcutRow.className = 'pw-quick-actions';
  const themeShortcut = document.createElement('button');
  themeShortcut.type = 'button';
  themeShortcut.className = 'mini-btn';
  themeShortcut.textContent = '🎨 Cycle Theme (Light/Dark/Sys)';
  themeShortcut.onclick = () => {
    const st = cycleThemeChoice();
    updateSettings({ theme: st.prefs.theme });
    showToast(`Theme: ${st.prefs.theme}`, 'info', 1600);
  };
  const openFullSettings = document.createElement('button');
  openFullSettings.type = 'button';
  openFullSettings.className = 'mini-btn';
  openFullSettings.textContent = '⚙ Open Full Settings';
  openFullSettings.onclick = () => document.getElementById('settings-btn')?.click();
  shortcutRow.append(themeShortcut, openFullSettings);

  behaviorCard.append(
    behHead,
    makeSelect(
      'AI Personality Tone',
      [
        ['warm', 'Warm & Friendly Companion'],
        ['concise', 'Crisp & Direct'],
        ['formal', 'Academic / Professional'],
        ['coach', 'Encouraging Study Coach'],
      ],
      beh.tone,
      (v) => {
        setCustomBehavior({ tone: v });
        showToast(`AI tone set to ${v}.`, 'success', 1600);
      }
    ),
    makeSelect(
      'Explanation Level',
      [
        ['simple', 'Beginner-Friendly (Analogies)'],
        ['balanced', 'Balanced Step-by-Step'],
        ['deep', 'Deep Technical & Math'],
      ],
      beh.explanationLevel,
      (v) => {
        setCustomBehavior({ explanationLevel: v });
        showToast(`Explanation level: ${v}.`, 'success', 1600);
      }
    ),
    makeSelect(
      'Default Answer Length',
      [
        ['short', 'Short (Quick bullets)'],
        ['normal', 'Normal (Balanced)'],
        ['detailed', 'Detailed Walkthroughs'],
      ],
      s.responseLength || 'normal',
      (v) => {
        updateSettings({ responseLength: v });
        setCustomBehavior({ responseLength: v });
        showToast(`Answer length: ${v}.`, 'success', 1600);
      }
    ),
    shortcutRow
  );

  const chatCard = document.createElement('section');
  chatCard.className = 'pw-card venus-card';
  const chatMount = document.createElement('div');
  chatCard.appendChild(chatMount);

  const rightCol = document.createElement('div');
  rightCol.className = 'pw-col-stack';
  rightCol.append(behaviorCard, chatCard);

  grid.append(profCard, rightCol);
  container.appendChild(grid);

  mountPlanetChat({
    container: chatMount,
    planet,
    placeholder: 'Ask Venus to fine-tune how BILLU AI behaves or teaches you...',
    onAssistantReply: () => {
      loadProfileFields();
      opts.onProfileSync?.();
    },
  });
}
