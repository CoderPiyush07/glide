// Glide project media references (v0.13.1).
// Pure helpers shared by main (require), renderer (window.GlideProjectMedia)
// and node tests. Root cause of the silent-voiceover restore bug: the
// autosave writer copied music/voiceover files into autosave-media/ but
// never stored their refs in proj.media, so a restored draft had the
// voiceover track settings with no file behind them — silent, no error.
// applyWrittenMedia is now the ONE place refs are written, for both
// project save and autosave.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideProjectMedia = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ROLE_FIELDS = {
    clip: 'file', cam: 'camFile', audio: 'audioFile',
    music: 'musicFile', voiceover: 'voiceoverFile',
  };
  var ROLES = Object.keys(ROLE_FIELDS);

  // rel: { role: 'folder/file.ext' } for media actually written to disk.
  // Sets refs for written roles; clears music/voiceover refs when the edit
  // has no such track (a deleted track must not resurrect its old file).
  function applyWrittenMedia(proj, rel) {
    proj.media = proj.media || {};
    rel = rel || {};
    ROLES.forEach(function (role) {
      if (rel[role]) proj.media[ROLE_FIELDS[role]] = rel[role];
    });
    var edit = proj.edit || {};
    if (!edit.music) proj.media.musicFile = null;
    // v0.14 multi-voiceover: mediaFiles roles are voiceover-<segmentId>;
    // collect them into media.voiceoverFiles [{id,file}] and keep the
    // legacy single voiceoverFile pointing at the first segment.
    var voFiles = Object.keys(rel).filter(function (k) { return k.indexOf('voiceover-') === 0; })
      .map(function (k) { return { id: k.slice('voiceover-'.length), file: rel[k] }; });
    var hasVoice = (Array.isArray(edit.voiceovers) && edit.voiceovers.length) || edit.voiceover;
    if (voFiles.length) {
      proj.media.voiceoverFiles = voFiles;
      proj.media.voiceoverFile = voFiles[0].file;
    }
    if (!hasVoice) { proj.media.voiceoverFile = null; proj.media.voiceoverFiles = []; }
    return proj;
  }

  // Roles whose track exists in the edit but whose file did not resolve.
  // These must surface in the UI (locate / re-record), never stay silent.
  function missingTrackRoles(proj, mediaPaths) {
    var edit = (proj && proj.edit) || {};
    var paths = mediaPaths || {};
    var out = [];
    if (edit.music && !paths.music) out.push('music');
    var vos = Array.isArray(edit.voiceovers) ? edit.voiceovers : (edit.voiceover ? [edit.voiceover] : []);
    var voPaths = paths.voiceovers || {};
    var anyMissing = vos.some(function (v) {
      return !(voPaths[v.id] || (vos.length === 1 && paths.voiceover));
    });
    if (vos.length && anyMissing) out.push('voiceover');
    return out;
  }

  // Heal old drafts/projects: the file was copied into the media folder
  // but its ref was never stored. Pick `role.<ext>` from a folder listing.
  var EXT_PREF = ['webm', 'mp3', 'wav', 'm4a', 'ogg', 'opus', 'aac', 'flac', 'mp4', 'mov'];
  function healFileName(fileNames, role) {
    var matches = (fileNames || []).filter(function (n) {
      return typeof n === 'string' && n.toLowerCase().indexOf(role + '.') === 0;
    });
    if (!matches.length) return null;
    matches.sort(function (a, b) {
      var ea = a.split('.').pop().toLowerCase(), eb = b.split('.').pop().toLowerCase();
      var ia = EXT_PREF.indexOf(ea), ib = EXT_PREF.indexOf(eb);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    return matches[0];
  }

  // Path -> file:// URL. The drive-letter colon must NOT be percent-encoded
  // (file:///C%3A/... fails to fetch/play on Windows — that was the restored
  // voiceover staying silent while its lane/waveform showed). UNC paths keep
  // their host. Spaces/#/? in segments are encoded.
  function fileUrlForPath(p) {
    var raw = String(p || '').replace(/\\/g, '/');
    if (!raw) return '';
    var enc = function (seg) { return encodeURIComponent(seg); };
    if (/^[a-zA-Z]:\//.test(raw)) {
      var parts = raw.split('/');
      return 'file:///' + parts[0] + '/' + parts.slice(1).map(enc).join('/');
    }
    if (raw.indexOf('//') === 0) {
      var uparts = raw.slice(2).split('/');
      return 'file://' + uparts.map(enc).join('/');
    }
    if (raw.charAt(0) === '/') return 'file://' + raw.split('/').map(enc).join('/');
    return 'file:///' + raw.split('/').map(enc).join('/');
  }

  // ---- v0.16.1 security helpers (pure; main + renderer + tests) ----
  // A .glide file is untrusted input: its media refs must never make Glide
  // read an arbitrary local file or a UNC/remote share (SMB credential
  // leak), and its edit blob must never smuggle a remote/CSS background.
  var MAX_PROJECT_BYTES = 32 * 1024 * 1024; // generous: bg dataURL + samples
  var MAX_BG_IMAGE_CHARS = 12 * 1024 * 1024; // ~9 MB image as base64
  var MAX_MEDIA_REF_CHARS = 1024;
  var MEDIA_KINDS = ['demo', 'recording', 'imported'];
  var MEDIA_EXTS = ['webm', 'mp4', 'mov', 'mkv', 'm4v', 'mp3', 'wav', 'm4a',
    'ogg', 'opus', 'aac', 'flac'];
  // Roles main will copy media for; voiceover-<id> ids are renderer-made
  // ('voice-<base36>-<n>'), so a tight charset loses nothing legitimate.
  var MEDIA_ROLE_RE = /^(clip|cam|audio|music|voiceover|voiceover-[A-Za-z0-9_-]{1,64})$/;

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }
  function hasControlChars(s) { return /[\u0000-\u001f\u007f]/.test(s); }

  // Plain, length-capped text for native dialogs / busy reasons: a crafted
  // project name must not spoof a dialog with newlines or control codes.
  function plainDialogText(value, maxLen) {
    var cap = typeof maxLen === 'number' && maxLen > 0 ? Math.floor(maxLen) : 500;
    var s = typeof value === 'string' ? value : '';
    s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > cap ? s.slice(0, cap - 1) + '…' : s;
  }

  // Normalize a path string (either separator) into segments, resolving
  // '.'/'..' lexically. Returns null on NUL/control chars or when '..'
  // climbs above the root of a relative path. `root` keeps the anchor:
  // 'C:' drive, '/' posix root, '//host/share' UNC, '' relative.
  function splitPath(p) {
    if (typeof p !== 'string' || !p || hasControlChars(p)) return null;
    var s = p.replace(/\\/g, '/');
    var root = '';
    var rest = s;
    var drive = /^([a-zA-Z]:)(\/|$)/.exec(s);
    if (s.indexOf('//') === 0) {
      var unc = /^\/\/([^/]+)\/([^/]+)(\/|$)/.exec(s);
      if (!unc) return null;
      root = '//' + unc[1] + '/' + unc[2];
      rest = s.slice(root.length);
    } else if (drive) {
      root = drive[1];
      rest = s.slice(2);
    } else if (s.charAt(0) === '/') {
      root = '/';
      rest = s;
    }
    var segs = [];
    var parts = rest.split('/');
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (!segs.length) {
          if (root) continue; // cannot climb above an absolute root
          return null; // relative traversal escapes its base
        }
        segs.pop();
        continue;
      }
      segs.push(seg);
    }
    return { root: root, segs: segs };
  }
  function joinSplit(sp) {
    if (!sp) return null;
    var body = sp.segs.join('/');
    if (sp.root === '/') return '/' + body;
    if (sp.root) return body ? sp.root + '/' + body : sp.root + '/';
    return body;
  }
  function isUncOrRemotePath(p) {
    if (typeof p !== 'string') return true;
    var s = p.trim();
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s) && !/^[a-zA-Z]:[\\/]/.test(s)) return true; // scheme:
    return s.indexOf('\\\\') === 0 || s.indexOf('//') === 0;
  }
  // Case-insensitive compare for Windows-drive/UNC paths, exact otherwise.
  function pathKey(p) {
    var sp = splitPath(p);
    if (!sp) return null;
    var joined = joinSplit(sp);
    return (/^[a-zA-Z]:/.test(sp.root) || sp.root.indexOf('//') === 0)
      ? joined.toLowerCase() : joined;
  }
  function isPathWithinDir(dir, p) {
    var dk = pathKey(dir);
    var pk = pathKey(p);
    if (!dk || !pk) return false;
    if (pk === dk) return true;
    var prefix = dk.charAt(dk.length - 1) === '/' ? dk : dk + '/';
    return pk.indexOf(prefix) === 0;
  }

  // Resolve one media ref from a project/autosave against its base dir
  // (project folder, or userData for autosave). Relative refs must stay
  // inside the base; absolute refs are only honoured when they already
  // point inside the base (legacy saves), never UNC/remote/outside.
  // Returns { path, rel } or null when the ref is unsafe/absent.
  function resolveProjectMediaPath(baseDir, ref) {
    if (typeof ref !== 'string' || !ref.trim() || ref.length > MAX_MEDIA_REF_CHARS) return null;
    var clean = ref.trim();
    if (hasControlChars(clean)) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) && !/^[a-zA-Z]:[\\/]/.test(clean)) return null;
    var base = splitPath(baseDir);
    if (!base || !base.root) return null; // base must be absolute
    var refSplit = splitPath(clean);
    if (!refSplit) return null;
    var abs;
    if (refSplit.root) {
      abs = joinSplit(refSplit);
      if (!isPathWithinDir(baseDir, abs)) return null; // incl. foreign UNC
    } else {
      if (!refSplit.segs.length) return null;
      abs = joinSplit({ root: base.root, segs: base.segs.concat(refSplit.segs) });
      if (!isPathWithinDir(baseDir, abs)) return null;
    }
    var baseKey = pathKey(baseDir);
    var rel = abs.slice(baseKey.length).replace(/^\//, '');
    // rel slice used the case-folded key length; lengths match, case of the
    // remainder comes from abs itself, which is what we want.
    return { path: abs, rel: rel };
  }

  function isSafeBgImage(v) {
    if (v === null || v === undefined) return true;
    if (typeof v !== 'string' || v.length > MAX_BG_IMAGE_CHARS) return false;
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
  }
  function isSafeBgColor(v) {
    return typeof v === 'string' &&
      (/^#[0-9a-fA-F]{3,8}$/.test(v) ||
       /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(v));
  }
  // Mutates + returns edit: drops remote/CSS-injecting background values and
  // prototype-pollution keys anywhere in the blob. Legit Glide edits only
  // ever store a data: image (file picker) and a hex colour.
  function sanitizeProjectEdit(edit) {
    if (!isPlainObject(edit)) return {};
    if ('bgCustomImage' in edit && !isSafeBgImage(edit.bgCustomImage)) edit.bgCustomImage = null;
    if ('bgCustomColor' in edit && !isSafeBgColor(edit.bgCustomColor)) edit.bgCustomColor = '#5b3df0';
    var seen = [];
    (function walk(v, depth) {
      if (!v || typeof v !== 'object' || depth > 40 || seen.indexOf(v) !== -1) return;
      seen.push(v);
      Object.keys(v).forEach(function (k) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          try { delete v[k]; } catch (_) { /* frozen: leave it */ }
          return;
        }
        walk(v[k], depth + 1);
      });
    })(edit, 0);
    return edit;
  }

  // Schema gate main applies before a parsed project reaches the renderer,
  // so a malformed file fails atomically with a visible error instead of
  // half-applying. Unknown extra fields are allowed (forward compat).
  function validateProjectObject(proj) {
    function bad(msg) { return { ok: false, error: 'Invalid Glide project file: ' + msg }; }
    if (!isPlainObject(proj)) return bad('expected a project object.');
    if (proj.app !== 'glide') return bad('expected app "glide".');
    if (proj.version !== 1) return bad('unsupported version ' +
      JSON.stringify(proj.version === undefined ? null : proj.version) + ' (this Glide reads version 1).');
    if (proj.name !== undefined && (typeof proj.name !== 'string' || proj.name.length > 500)) {
      return bad('name must be a short string.');
    }
    if (proj.media !== undefined && proj.media !== null && !isPlainObject(proj.media)) {
      return bad('media must be an object.');
    }
    if (proj.edit !== undefined && proj.edit !== null && !isPlainObject(proj.edit)) {
      return bad('edit must be an object.');
    }
    var media = proj.media || {};
    if (media.kind !== undefined && media.kind !== null && MEDIA_KINDS.indexOf(media.kind) === -1) {
      return bad('unknown media kind ' + JSON.stringify(String(media.kind)) + '.');
    }
    var fields = ['file', 'camFile', 'audioFile', 'musicFile', 'voiceoverFile', 'originalName'];
    for (var i = 0; i < fields.length; i++) {
      var v = media[fields[i]];
      if (v !== undefined && v !== null &&
          (typeof v !== 'string' || v.length > MAX_MEDIA_REF_CHARS || hasControlChars(v))) {
        return bad('media.' + fields[i] + ' must be a short file reference.');
      }
    }
    if (media.voiceoverFiles !== undefined && media.voiceoverFiles !== null) {
      if (!Array.isArray(media.voiceoverFiles) || media.voiceoverFiles.length > 200) {
        return bad('media.voiceoverFiles must be a list of at most 200 files.');
      }
      for (var j = 0; j < media.voiceoverFiles.length; j++) {
        var vf = media.voiceoverFiles[j];
        if (!isPlainObject(vf) ||
            (vf.id !== undefined && vf.id !== null &&
             (typeof vf.id !== 'string' || vf.id.length > 128)) ||
            (vf.file !== undefined && vf.file !== null &&
             (typeof vf.file !== 'string' || vf.file.length > MAX_MEDIA_REF_CHARS))) {
          return bad('media.voiceoverFiles entries must be {id, file} references.');
        }
      }
    }
    return { ok: true };
  }

  return {
    ROLE_FIELDS: ROLE_FIELDS, ROLES: ROLES,
    fileUrlForPath: fileUrlForPath,
    applyWrittenMedia: applyWrittenMedia,
    missingTrackRoles: missingTrackRoles,
    healFileName: healFileName,
    MAX_PROJECT_BYTES: MAX_PROJECT_BYTES,
    MAX_BG_IMAGE_CHARS: MAX_BG_IMAGE_CHARS,
    MEDIA_EXTS: MEDIA_EXTS,
    plainDialogText: plainDialogText,
    isUncOrRemotePath: isUncOrRemotePath,
    isPathWithinDir: isPathWithinDir,
    resolveProjectMediaPath: resolveProjectMediaPath,
    isSafeBgImage: isSafeBgImage,
    isSafeBgColor: isSafeBgColor,
    sanitizeProjectEdit: sanitizeProjectEdit,
    validateProjectObject: validateProjectObject,
    isValidMediaRole: function (role) {
      return typeof role === 'string' && MEDIA_ROLE_RE.test(role);
    },
    isValidMediaExt: function (ext) {
      return typeof ext === 'string' && MEDIA_EXTS.indexOf(ext.toLowerCase()) !== -1;
    },
  };
});
