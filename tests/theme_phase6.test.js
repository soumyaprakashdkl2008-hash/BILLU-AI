import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_THEME_PREFS,
  getNextScheduleBoundary,
  isWithinSchedule,
  parseTimeMinutes,
  resolveThemeState,
  sanitizeThemePrefs,
} from '../public/js/themeLogic.js';

test('sanitizeThemePrefs handles null, invalid JSON, arrays, and out-of-range fields', () => {
  assert.deepEqual(sanitizeThemePrefs(null), DEFAULT_THEME_PREFS);
  assert.deepEqual(sanitizeThemePrefs('{broken json'), DEFAULT_THEME_PREFS);
  assert.deepEqual(sanitizeThemePrefs([]), DEFAULT_THEME_PREFS);

  const sanitized = sanitizeThemePrefs({
    theme: 'neon',
    nightEnabled: 1,
    nightIntensity: 'ultra',
    scheduleEnabled: true,
    scheduleStart: '99:99',
    scheduleEnd: '05:30',
  });
  assert.equal(sanitized.theme, 'dark');
  assert.equal(sanitized.nightEnabled, true);
  assert.equal(sanitized.nightIntensity, 'medium');
  assert.equal(sanitized.scheduleEnabled, true);
  assert.equal(sanitized.scheduleStart, '22:00');
  assert.equal(sanitized.scheduleEnd, '05:30');
});

test('parseTimeMinutes converts HH:MM accurately and rejects malformed input', () => {
  assert.equal(parseTimeMinutes('00:00'), 0);
  assert.equal(parseTimeMinutes('22:15'), 22 * 60 + 15);
  assert.equal(parseTimeMinutes('invalid'), 0);
});

test('isWithinSchedule handles midnight-crossing windows accurately (22:00 -> 06:00)', () => {
  const t2159 = new Date(2026, 11, 18, 21, 59, 0);
  const t2200 = new Date(2026, 11, 18, 22, 0, 0);
  const t0230 = new Date(2026, 11, 19, 2, 30, 0);
  const t0600 = new Date(2026, 11, 19, 6, 0, 0);

  assert.equal(isWithinSchedule(t2159, '22:00', '06:00'), false);
  assert.equal(isWithinSchedule(t2200, '22:00', '06:00'), true);
  assert.equal(isWithinSchedule(t0230, '22:00', '06:00'), true);
  assert.equal(isWithinSchedule(t0600, '22:00', '06:00'), false);
});

test('isWithinSchedule handles same-day windows and equal start/end edge case', () => {
  const t1300 = new Date(2026, 11, 18, 13, 0, 0);
  const t1800 = new Date(2026, 11, 18, 18, 0, 0);
  assert.equal(isWithinSchedule(t1300, '12:00', '17:00'), true);
  assert.equal(isWithinSchedule(t1800, '12:00', '17:00'), false);
  assert.equal(isWithinSchedule(t1300, '12:00', '12:00'), false);
});

test('getNextScheduleBoundary picks earliest strictly-future start or end boundary', () => {
  const t2100 = new Date(2026, 11, 18, 21, 0, 0);
  const b1 = new Date(getNextScheduleBoundary(t2100, '22:00', '06:00'));
  assert.equal(b1.getHours(), 22);
  assert.equal(b1.getDate(), 18);

  const t2300 = new Date(2026, 11, 18, 23, 0, 0);
  const b2 = new Date(getNextScheduleBoundary(t2300, '22:00', '06:00'));
  assert.equal(b2.getHours(), 6);
  assert.equal(b2.getDate(), 19);
});

test('resolveThemeState handles system auto, night intensities, and manual schedule override', () => {
  const sysLight = resolveThemeState({ theme: 'system', nightEnabled: true, nightIntensity: 'high' }, { prefersDark: false });
  assert.equal(sysLight.dataTheme, 'light');
  assert.equal(sysLight.dataNight, 'high');
  assert.equal(sysLight.nightActive, true);

  const t2330 = new Date(2026, 11, 18, 23, 30, 0);
  const boundary = getNextScheduleBoundary(t2330, '22:00', '06:00');
  const overridden = resolveThemeState(
    {
      theme: 'dark',
      scheduleEnabled: true,
      scheduleStart: '22:00',
      scheduleEnd: '06:00',
      manualOverride: { active: true, enabled: false, untilMs: boundary },
    },
    { prefersDark: true, now: t2330 }
  );
  assert.equal(overridden.nightActive, false);
  assert.equal(overridden.dataNight, 'off');

  const expiredOverride = resolveThemeState(
    {
      theme: 'dark',
      scheduleEnabled: true,
      scheduleStart: '22:00',
      scheduleEnd: '06:00',
      manualOverride: { active: true, enabled: false, untilMs: boundary },
    },
    { prefersDark: true, now: new Date(boundary + 1000) }
  );
  // At 06:00:01 scheduled state is outside 22:00-06:00 -> off
  assert.equal(expiredOverride.nightActive, false);

  const t2345Next = new Date(2026, 11, 19, 23, 45, 0);
  const activeWindowExpiredOverride = resolveThemeState(
    {
      theme: 'dark',
      nightIntensity: 'medium',
      scheduleEnabled: true,
      scheduleStart: '22:00',
      scheduleEnd: '06:00',
      manualOverride: { active: true, enabled: false, untilMs: boundary },
    },
    { prefersDark: true, now: t2345Next }
  );
  assert.equal(activeWindowExpiredOverride.nightActive, true);
  assert.equal(activeWindowExpiredOverride.dataNight, 'medium');
});
