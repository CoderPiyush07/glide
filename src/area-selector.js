// Area selector overlay: drag a box, move it, resize with handles,
// Enter/button confirms, Esc cancels. All coords are DIP inside this
// display window; main/renderer convert to capture pixels.
(function () {
  'use strict';
  const A = window.GlideArea;
  const box = document.getElementById('box');
  const label = document.getElementById('label');
  const bar = document.getElementById('bar');
  const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const handleEls = {};
  for (const h of HANDLES) {
    const el = document.createElement('div');
    el.className = 'handle h-' + h;
    el.dataset.handle = h;
    box.appendChild(el);
    handleEls[h] = el;
  }
  let rect = null;       // current selection {x,y,width,height} DIP
  let drag = null;       // {kind:'new'|'move'|'resize', handle, sx, sy, start}
  const W = () => window.innerWidth, H = () => window.innerHeight;

  function paint() {
    if (!rect) { box.style.display = 'none'; bar.style.display = 'none'; return; }
    box.style.display = 'block';
    box.style.left = rect.x + 'px'; box.style.top = rect.y + 'px';
    box.style.width = rect.width + 'px'; box.style.height = rect.height + 'px';
    label.textContent = rect.width + ' × ' + rect.height;
    label.style.top = rect.y < 36 ? '6px' : '-30px';
    bar.style.display = 'flex';
    const bw = 230;
    bar.style.left = Math.min(Math.max(8, rect.x + rect.width - bw), W() - bw - 8) + 'px';
    const below = rect.y + rect.height + 12;
    bar.style.top = (below + 40 < H() ? below : Math.max(8, rect.y - 46)) + 'px';
  }
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('#bar')) return;
    const handle = e.target.dataset && e.target.dataset.handle;
    if (handle && rect) {
      drag = { kind: 'resize', handle, sx: e.clientX, sy: e.clientY, start: { ...rect } };
    } else if (rect && e.target.closest('#box')) {
      drag = { kind: 'move', sx: e.clientX, sy: e.clientY, start: { ...rect } };
    } else {
      drag = { kind: 'new', sx: e.clientX, sy: e.clientY, start: null };
      rect = A.normalizeRect(e.clientX, e.clientY, e.clientX, e.clientY, W(), H());
    }
    paint();
    e.preventDefault();
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (drag.kind === 'new') rect = A.normalizeRect(drag.sx, drag.sy, e.clientX, e.clientY, W(), H());
    else if (drag.kind === 'move') rect = A.moveRect(drag.start, dx, dy, W(), H());
    else rect = A.resizeRect(drag.start, drag.handle, dx, dy, W(), H());
    paint();
  });
  document.addEventListener('mouseup', () => { drag = null; paint(); });
  document.addEventListener('dblclick', (e) => {
    if (rect && e.target.closest('#box')) confirm();
  });
  function confirm() { if (rect) window.glideArea.confirm({ ...rect }); }
  function cancel() { window.glideArea.cancel(); }
  document.getElementById('okBtn').addEventListener('click', confirm);
  document.getElementById('cancelBtn').addEventListener('click', cancel);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter') confirm();
  });
})();
