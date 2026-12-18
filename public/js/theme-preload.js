// Render-blocking pre-paint theme initializer (runs synchronously in <head> before CSS so zero FOUC occurs).
(function () {
  var dataTheme = 'dark';
  var dataNight = 'off';
  var metaColor = '#010308';
  try {
    var raw = localStorage.getItem('billu_theme_v1');
    var p = raw ? JSON.parse(raw) : {};
    var theme = p && (p.theme === 'light' || p.theme === 'dark' || p.theme === 'system') ? p.theme : 'dark';
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    dataTheme = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;

    var nightActive = Boolean(p && p.nightEnabled);
    if (p && p.scheduleEnabled && p.scheduleStart && p.scheduleEnd) {
      var now = new Date();
      if (p.manualOverride && p.manualOverride.active && now.getTime() < p.manualOverride.untilMs) {
        nightActive = Boolean(p.manualOverride.enabled);
      } else {
        var mins = now.getHours() * 60 + now.getMinutes();
        var sp = String(p.scheduleStart).split(':');
        var ep = String(p.scheduleEnd).split(':');
        var sMin = Number(sp[0]) * 60 + Number(sp[1]);
        var eMin = Number(ep[0]) * 60 + Number(ep[1]);
        nightActive = sMin < eMin ? (mins >= sMin && mins < eMin) : (mins >= sMin || mins < eMin);
      }
    }
    var intensity = p && (p.nightIntensity === 'low' || p.nightIntensity === 'medium' || p.nightIntensity === 'high')
      ? p.nightIntensity
      : 'medium';
    dataNight = nightActive ? intensity : 'off';
    metaColor = dataTheme === 'dark' ? (nightActive ? '#120d08' : '#010308') : (nightActive ? '#f2e4cd' : '#e2ecfb');
  } catch (e) {}

  document.documentElement.setAttribute('data-theme', dataTheme);
  document.documentElement.setAttribute('data-night', dataNight);
  var meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', metaColor);
})();
