'use strict';
// Glide icon set: clean inline SVG line icons (Lucide-style), stroke
// currentColor, 24 viewBox, stroke-width 1.8. No emoji/unicode glyphs in UI.
(function (root) {
  const P = {
    frame: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    cursor: '<path d="M5 3.5 19 11l-6.2 1.6L9.5 19z"/>',
    camera: '<path d="m16 10 6-3.5v11L16 14"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    captions: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 12h4M13 12h5M6 15.5h7M16 15.5h2"/>',
    settings: '<path d="M4 7h9M17.5 7H20M4 12h3M11.5 12H20M4 17h11M19.5 17H20"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="12" r="2.2"/><circle cx="17" cy="17" r="2.2"/>',
    help: '<circle cx="12" cy="12" r="9.2"/><path d="M9.6 9.2A2.6 2.6 0 1 1 12 12.4V14"/><circle cx="12" cy="17.2" r=".4" fill="currentColor"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8A2 2 0 0 1 21 9.5V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    expand: '<path d="M15 3h6v6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/><path d="M9 21H3v-6"/>',
    upload: '<path d="M12 16V5"/><path d="m7 9.5 5-5 5 5"/><path d="M4 16v3.5A1.5 1.5 0 0 0 5.5 21h13A1.5 1.5 0 0 0 20 19.5V16"/>',
    undo: '<path d="M8.5 5.5 4.5 9.5l4 4"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
    redo: '<path d="m15.5 5.5 4 4-4 4"/><path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    export: '<path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13A1.5 1.5 0 0 0 20 18.5V15"/>',
    record: '<circle cx="12" cy="12" r="6.5" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
    crop: '<path d="M6 2.5v13a2 2 0 0 0 2 2h13.5"/><path d="M2.5 6h13a2 2 0 0 1 2 2v13.5"/>',
    auto: '<rect x="3" y="5" width="18" height="14" rx="2" stroke-dasharray="3.5 3"/>',
    chevron: '<path d="m6 9.5 6 6 6-6"/>',
    skipBack: '<path d="M6 5v14"/><path d="M19 6.5v11L9.5 12z" fill="currentColor" stroke="none"/>',
    skipFwd: '<path d="M18 5v14"/><path d="M5 6.5v11L14.5 12z" fill="currentColor" stroke="none"/>',
    back10: '<path d="M4.5 9.5A8 8 0 1 1 4 14"/><path d="M4 4.5v5h5"/>',
    fwd10: '<path d="M19.5 9.5A8 8 0 1 0 20 14"/><path d="M20 4.5v5h-5"/>',
    play: '<path d="M7.5 4.8v14.4L19 12z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor" stroke="none"/>',
    scissors: '<circle cx="6" cy="6.5" r="2.8"/><circle cx="6" cy="17.5" r="2.8"/><path d="M8.2 8.4 20 19.5M8.2 15.6 20 4.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20.5 20.5-4.8-4.8"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4.5 18 5-5 3.5 3.5L17.5 12l2 2"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="7.5" r="1" fill="currentColor"/><circle cx="16" cy="10" r="1" fill="currentColor"/><path d="M12 21a2.4 2.4 0 0 1 0-4.8h2.2a2.8 2.8 0 0 0 2.8-2.8"/>',
    gradient: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" opacity=".55"/>',
    squareDashed: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3.5 3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    padding: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/>',
    radius: '<path d="M4 20V10a6 6 0 0 1 6-6h10"/>',
    blur: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" opacity=".65"/>',
    shadow: '<path d="m12 3.5 8.5 4.7L12 13 3.5 8.2z"/><path d="m4.5 12.8 7.5 4.2 7.5-4.2M4.5 16.8l7.5 4.2 7.5-4.2" opacity=".65"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    gauge: '<path d="M4.5 19a9 9 0 1 1 15 0"/><path d="m12 14.5 4-5"/><circle cx="12" cy="14.5" r="1.1" fill="currentColor"/>',
    video: '<rect x="2.5" y="6" width="13" height="12" rx="2"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    split: '<circle cx="6" cy="6.5" r="2.8"/><circle cx="6" cy="17.5" r="2.8"/><path d="M8.2 8.4 20 19.5M8.2 15.6 20 4.5"/><path d="M12 3v3M12 18v3" stroke-dasharray="2 2"/>',
    reset: '<path d="M4.5 9.5A8 8 0 1 1 4 14"/><path d="M4 4.5v5h5"/>',
    magnet: '<path d="M6 3.5v8a6 6 0 0 0 12 0v-8"/><path d="M6 3.5h4.5V8H6zM13.5 3.5H18V8h-4.5z"/>',
    crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 6.2A9.6 9.6 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.3 3.7M6 8.4A16.4 16.4 0 0 0 2.5 12S6 18 12 18c1.2 0 2.3-.2 3.3-.6"/>',
    annotate: '<path d="M5 19.5 6.2 15 16.8 4.4a2.1 2.1 0 0 1 3 3L9.2 18z"/><path d="m14.8 6.4 3 3"/><path d="M4 21h7"/>',
    styles: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3.5 12.5 8.5 4.7 8.5-4.7"/><path d="m3.5 16.8 8.5 4.7 8.5-4.7" opacity=".55"/>',
    type: '<path d="M5 6V4.5h14V6"/><path d="M12 4.5V20"/><path d="M9 20h6"/>',
    arrowUpRight: '<path d="M6 18 18 6"/><path d="M9 5.5h9.5V15"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8L3.5 9.7l5.9-.9z"/>',
    audio: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4"/>',
    music: '<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
    loop: '<path d="m17 2.5 3.5 3.5L17 9.5"/><path d="M20.5 6H8a5 5 0 0 0-5 5v1"/><path d="m7 21.5-3.5-3.5L7 14.5"/><path d="M3.5 18H16a5 5 0 0 0 5-5v-1"/>',
    zoomIn: '<circle cx="11" cy="11" r="6.5"/><path d="m20.5 20.5-4.8-4.8M11 8.5v5M8.5 11h5"/>',
    zoomOut: '<circle cx="11" cy="11" r="6.5"/><path d="m20.5 20.5-4.8-4.8M8.5 11h5"/>',
    fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/><path d="M3 12h18"/>',
    pencil: '<path d="M5 19.5 6.2 15 16.8 4.4a2.1 2.1 0 0 1 3 3L9.2 18z"/><path d="m14.8 6.4 3 3"/>',
    bug: '<path d="m8 2 1.9 1.9M14.1 3.9 16 2M9 7.1V5a3 3 0 0 1 6 0v2.1"/><path d="M12 20v-9"/><path d="M6.5 13H4a2 2 0 0 1-2-2v-1.5M20 9.5V11a2 2 0 0 1-2 2h-2.5M6.5 17H4a2 2 0 0 0-2 2v1.5M20 20.5V19a2 2 0 0 0-2-2h-2.5"/><rect x="6.5" y="7" width="11" height="14" rx="5.5"/>',
  };
  function svg(name, size) {
    const body = P[name] || P.frame;
    const s = size || 18;
    return `<svg class="svg-icon" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }
  function hydrate(scope) {
    (scope || document).querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = svg(el.dataset.icon, parseInt(el.dataset.iconSize || '18', 10));
    });
  }
  root.GlideIcons = { svg, hydrate, names: Object.keys(P) };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrate());
    else hydrate();
  }
})(typeof self !== 'undefined' ? self : this);
