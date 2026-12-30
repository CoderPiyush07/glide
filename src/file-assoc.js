// v0.16: .glide file association helpers (pure, unit-tested).
// The installer registers HKCU\Software\Classes\.glide -> Glide.Project
// with shell\open\command  "<install>\Glide.exe" "%1", so a double-click
// arrives here as a plain argv entry. Also handles drag-onto-exe and
// `Glide.exe path\to\project.glide` from a terminal.
const path = require('path');

function isGlideProjectPath(p) {
  // v0.16.1: cap length and reject control characters — an argv/open-file
  // path is later shown in dialogs and handed to the renderer.
  return typeof p === 'string' && p.length <= 4096 &&
    !/[\u0000-\u001f\u007f]/.test(p) && /\.glide$/i.test(p.trim());
}

// First .glide argument wins; flags (--screenshot=...) and the exe/script
// paths are ignored. Relative paths resolve against cwd (Explorer passes
// absolute, terminals may not).
function glidePathFromArgv(argv, cwd) {
  for (const arg of argv || []) {
    if (!arg || arg.startsWith('-')) continue;
    if (!isGlideProjectPath(arg)) continue;
    const clean = arg.trim().replace(/^"|"$/g, '');
    const windowsAbs = /^[a-zA-Z]:[\\/]/.test(clean) || clean.startsWith('\\\\');
    return (windowsAbs || path.isAbsolute(clean)) ? clean : path.resolve(cwd || process.cwd(), clean);
  }
  return null;
}

module.exports = { isGlideProjectPath, glidePathFromArgv };
