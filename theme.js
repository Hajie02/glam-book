// Runs before the first paint, so the app never flashes the wrong colours.
function readTheme() {
  try { return JSON.parse(localStorage.getItem('glam-theme')) ?? {}; } catch { return {}; }
}
function applyTheme(t = readTheme()) {
  const root = document.documentElement;
  if (t.look) root.dataset.theme = t.look; else delete root.dataset.theme;
  for (const k of ['light', 'light-on', 'dark', 'dark-on']) {
    if (t.tones?.[k]) root.style.setProperty(`--tint-${k}`, t.tones[k]); else root.style.removeProperty(`--tint-${k}`);
  }
}
applyTheme();
// First launch: shows #welcome instead of the app, from the very first frame.
if ([null, 'replay'].includes(localStorage.getItem('glam-welcome'))) document.documentElement.classList.add('welcome');
