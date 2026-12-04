// Per-browser notification preferences (kept in localStorage; never sent to the server).
const KEY = 'cs:prefs';
export const getPrefs = () => { try { return { desktop: false, sound: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { desktop: false, sound: true }; } };
export const setPrefs = (p) => { try { localStorage.setItem(KEY, JSON.stringify({ ...getPrefs(), ...p })); } catch { /* storage unavailable */ } };

let ctx;
export function beep() {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.04;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12);
  } catch { /* audio blocked until the user interacts with the page */ }
}

/** Desktop notification + sound, only when the user is not already looking at the conversation. */
export function alertUser({ title, body, onClick }) {
  const p = getPrefs();
  if (p.sound) beep();
  if (p.desktop && typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState === 'hidden') {
    const n = new Notification(title, { body, icon: '/favicon.svg', tag: 'connectsphere' });
    n.onclick = () => { window.focus(); onClick?.(); n.close(); };
  }
}
