// Recording overlay pill: pulsing dot, elapsed timer, mic indicator, Stop.
// Shown in its own always-on-top, content-protected window (see main.js),
// so it never appears in the recording itself.
(function () {
  const timerEl = document.getElementById('timer');
  const micEl = document.getElementById('mic');
  const stopBtn = document.getElementById('stopBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const dotEl = document.querySelector('.dot');
  const params = new URLSearchParams(location.search);
  if (params.get('mock')) document.body.classList.add('mock');

  const MIC_ON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 19v3"/></svg>';
  const MIC_OFF = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 19v3"/><line x1="4" y1="4" x2="20" y2="20"/></svg>';

  let startedAt = Date.now();
  let pausedTotal = 0, pausedAt = null;
  function fmt(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = h ? String(m).padStart(2, '0') : String(m);
    return (h ? h + ':' : '') + mm + ':' + String(sec).padStart(2, '0');
  }
  function tick() { const end = pausedAt || Date.now(); timerEl.textContent = fmt(end - startedAt - pausedTotal); }
  function applyState(st) {
    if (!st) return;
    if (st.startedAt) startedAt = st.startedAt;
    if (typeof st.pausedTotal === 'number') pausedTotal = st.pausedTotal;
    pausedAt = st.pausedAt || null;
    if (pauseBtn) {
      pauseBtn.textContent = pausedAt ? 'Resume' : 'Pause';
      pauseBtn.title = pausedAt ? 'Resume recording (Ctrl+Shift+P)' : 'Pause recording (Ctrl+Shift+P)';
    }
    if (dotEl) dotEl.classList.toggle('paused', !!pausedAt);
    const micOn = !!st.micOn;
    micEl.innerHTML = micOn ? MIC_ON : MIC_OFF;
    micEl.classList.toggle('off', !micOn);
    micEl.title = micOn ? 'Microphone on' : 'Microphone off';
    stopBtn.disabled = false; // window is reused across recordings
    tick();
  }
  applyState({ startedAt: params.get('mock') ? Date.now() - 42000 : Date.now(), micOn: true });
  setInterval(tick, 250);

  if (window.glideAPI && window.glideAPI.onOverlayState) {
    window.glideAPI.onOverlayState(applyState);
  }
  if (pauseBtn) pauseBtn.addEventListener('click', () => {
    if (window.glideAPI && window.glideAPI.overlayPause) window.glideAPI.overlayPause();
  });
  stopBtn.addEventListener('click', () => {
    stopBtn.disabled = true;
    if (window.glideAPI && window.glideAPI.overlayStop) window.glideAPI.overlayStop();
  });
})();
