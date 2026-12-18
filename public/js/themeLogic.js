// Pure theme & Night-mode schedule calculation logic (zero DOM dependencies for unit testing).

export const THEME_STORAGE_KEY = 'billu_theme_v1';

export const DEFAULT_THEME_PREFS = {
  theme: 'dark', // 'light' | 'dark' | 'system'
  nightEnabled: false,
  nightIntensity: 'medium', // 'low' | 'medium' | 'high'
  scheduleEnabled: false,
  scheduleStart: '22:00',
  scheduleEnd: '06:00',
  manualOverride: null, // { active: boolean, enabled: boolean, untilMs: number }
};

const VALID_THEMES = new Set(['light', 'dark', 'system']);
const VALID_INTENSITIES = new Set(['low', 'medium', 'high']);

/** Validate and normalize persisted or raw theme preferences, safely handling corrupt values. */
export function sanitizeThemePrefs(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { obj = null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ...DEFAULT_THEME_PREFS };
  }

  const timeOk = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  let manualOverride = null;
  if (obj.manualOverride && typeof obj.manualOverride === 'object' && typeof obj.manualOverride.untilMs === 'number') {
    manualOverride = {
      active: Boolean(obj.manualOverride.active),
      enabled: Boolean(obj.manualOverride.enabled),
      untilMs: obj.manualOverride.untilMs,
    };
  }

  return {
    theme: VALID_THEMES.has(obj.theme) ? obj.theme : DEFAULT_THEME_PREFS.theme,
    nightEnabled: Boolean(obj.nightEnabled),
    nightIntensity: VALID_INTENSITIES.has(obj.nightIntensity) ? obj.nightIntensity : DEFAULT_THEME_PREFS.nightIntensity,
    scheduleEnabled: Boolean(obj.scheduleEnabled),
    scheduleStart: timeOk(obj.scheduleStart) ? obj.scheduleStart : DEFAULT_THEME_PREFS.scheduleStart,
    scheduleEnd: timeOk(obj.scheduleEnd) ? obj.scheduleEnd : DEFAULT_THEME_PREFS.scheduleEnd,
    manualOverride,
  };
}

export function parseTimeMinutes(hhmm) {
  if (!hhmm || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Return true if `nowDate` falls inside [startHHMM, endHHMM).
 * Handles ranges crossing midnight cleanly (e.g. 22:00 -> 06:00).
 */
export function isWithinSchedule(nowDate, startHHMM = '22:00', endHHMM = '06:00') {
  const dt = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const mins = dt.getHours() * 60 + dt.getMinutes();
  const start = parseTimeMinutes(startHHMM);
  const end = parseTimeMinutes(endHHMM);
  if (start === end) return false;
  if (start < end) {
    return mins >= start && mins < end;
  }
  // Midnight-crossing schedule (e.g. 22:00..23:59 or 00:00..05:59)
  return mins >= start || mins < end;
}

/** Compute the timestamp (ms) of the next schedule boundary (start or end) strictly after `nowDate`. */
export function getNextScheduleBoundary(nowDate, startHHMM = '22:00', endHHMM = '06:00') {
  const now = nowDate instanceof Date ? new Date(nowDate.getTime()) : new Date(nowDate);
  const candidates = [];
  for (const hhmm of [startHHMM, endHHMM]) {
    const [h, m] = [Math.floor(parseTimeMinutes(hhmm) / 60), parseTimeMinutes(hhmm) % 60];
    const todayBoundary = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
    if (todayBoundary.getTime() > now.getTime()) {
      candidates.push(todayBoundary.getTime());
    } else {
      const tomorrowBoundary = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, m, 0, 0);
      candidates.push(tomorrowBoundary.getTime());
    }
  }
  return Math.min(...candidates);
}

/** Resolve active DOM attributes (`data-theme`, `data-night`) and browser meta `theme-color`. */
export function resolveThemeState(prefsInput, { prefersDark = true, now = new Date() } = {}) {
  const prefs = sanitizeThemePrefs(prefsInput);
  const dataTheme = prefs.theme === 'system' ? (prefersDark ? 'dark' : 'light') : prefs.theme;

  let nightActive = prefs.nightEnabled;
  if (prefs.scheduleEnabled) {
    const scheduledOn = isWithinSchedule(now, prefs.scheduleStart, prefs.scheduleEnd);
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    if (prefs.manualOverride?.active && nowMs < prefs.manualOverride.untilMs) {
      nightActive = prefs.manualOverride.enabled;
    } else {
      nightActive = scheduledOn;
    }
  }

  const dataNight = nightActive ? prefs.nightIntensity : 'off';
  const metaThemeColor =
    dataTheme === 'dark'
      ? nightActive ? '#120d08' : '#010308'
      : nightActive ? '#f2e4cd' : '#e2ecfb';

  return {
    prefs,
    dataTheme,
    dataNight,
    nightActive,
    metaThemeColor,
  };
}
