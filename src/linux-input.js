// X11 click detection via the optional `xinput` tool (Linux step 2).
//
// Wayland blocks global click reads by design; X11 allows them.
// Rather than a native dependency, Glide spawns
// `xinput test-xi2 --root` when present and parses ButtonPress /
// ButtonRelease events for the left button (detail 1). If xinput is
// missing or dies, click detection reports 'position-only' and the
// renderer falls back to cursor-pause zooms — never fake clicks.
'use strict';

// Stateful line parser for `xinput test-xi2 --root` output:
//   EVENT type 4 (ButtonPress)
//       device: 2 (11)
//       detail: 1
//   EVENT type 5 (ButtonRelease)
//       detail: 1
// feed(line) returns true/false for left-button down state changes,
// or null when the line carries no completed left-button event.
function createXinputParser() {
  let pending = null; // 'press' | 'release' awaiting its detail line
  return {
    feed(line) {
      const s = String(line || '');
      if (/EVENT type 4 \(ButtonPress\)/.test(s)) { pending = 'press'; return null; }
      if (/EVENT type 5 \(ButtonRelease\)/.test(s)) { pending = 'release'; return null; }
      if (/^EVENT type /.test(s)) { pending = null; return null; }
      const m = s.match(/^\s*detail:\s*(\d+)/);
      if (m && pending) {
        const kind = pending;
        pending = null;
        if (Number(m[1]) !== 1) return null; // left button only
        return kind === 'press';
      }
      return null;
    },
  };
}

module.exports = { createXinputParser };
