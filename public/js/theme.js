// Theme & Night Mode state controller: persistence, OS live watch, cross-tab storage sync, and schedule timer.
import {
  DEFAULT_THEME_PREFS,
  getNextScheduleBoundary,
  resolveThemeState,
  sanitizeThemePrefs,
  THEME_STORAGE_KEY,
} from './themeLogic.js';

let currentPrefs = loadThemePrefs();
const listeners = new Set();

function prefersDarkMedia() {
  return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
}

export function loadThemePrefs() {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) return sanitizeThemePrefs(raw);
  } catch {}
  return { ...DEFAULT_THEME_PREFS };
}

function saveThemePrefs(next) {
  currentPrefs = sanitizeThemePrefs(next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(currentPrefs));
  } catch {}
}

export function getThemeState() {
  return resolveThemeState(currentPrefs, { prefersDark: prefersDarkMedia(), now: new Date() });
}

export function applyThemeState() {
  const resolved = getThemeState();
  // Expire elapsed manual overrides silently
  if (currentPrefs.manualOverride?.active && Date.now() >= currentPrefs.manualOverride.untilMs) {
    saveThemePrefs({ ...currentPrefs, manualOverride: null });
  }
  document.documentElement.setAttribute('data-theme', resolved.dataTheme);
  document.documentElement.setAttribute('data-night', resolved.dataNight);
  document.body?.classList.toggle('theme-light', resolved.dataTheme === 'light');
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', resolved.metaThemeColor);
  for (const fn of listeners) fn(resolved);
  return resolved;
}

export function subscribeTheme(fn) {
  listeners.add(fn);
  fn(getThemeState());
  return () => listeners.delete(fn);
}

export function setThemeChoice(theme) {
  saveThemePrefs({ ...currentPrefs, theme });
  return applyThemeState();
}

export function cycleThemeChoice() {
  const order = ['light', 'dark', 'system'];
  const idx = order.indexOf(currentPrefs.theme);
  const next = order[(idx + 1) % order.length];
  return setThemeChoice(next);
}

export function toggleNightMode() {
  const nowState = getThemeState();
  const nextEnabled = !nowState.nightActive;
  let manualOverride = null;
  if (currentPrefs.scheduleEnabled) {
    manualOverride = {
      active: true,
      enabled: nextEnabled,
      untilMs: getNextScheduleBoundary(new Date(), currentPrefs.scheduleStart, currentPrefs.scheduleEnd),
    };
  }
  saveThemePrefs({ ...currentPrefs, nightEnabled: nextEnabled, manualOverride });
  return applyThemeState();
}

export function setNightOptions(patch) {
  const clearOverride = patch.scheduleEnabled !== undefined || patch.scheduleStart !== undefined || patch.scheduleEnd !== undefined;
  saveThemePrefs({
    ...currentPrefs,
    ...patch,
    ...(clearOverride ? { manualOverride: null } : {}),
  });
  return applyThemeState();
}

export function resetThemePrefs() {
  saveThemePrefs({ ...DEFAULT_THEME_PREFS });
  return applyThemeState();
}

// Live OS scheme updates
window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener('change', () => {
  if (currentPrefs.theme === 'system') applyThemeState();
});

// Sync theme & night state immediately across open tabs
window.addEventListener('storage', (e) => {
  if (e.key === THEME_STORAGE_KEY) {
    currentPrefs = loadThemePrefs();
    applyThemeState();
  }
});

// Evaluate schedule every minute
const scheduleTimer = setInterval(() => {
  if (currentPrefs.scheduleEnabled) applyThemeState();
}, 60_000);
if (scheduleTimer.unref) scheduleTimer.unref();

applyThemeState();
