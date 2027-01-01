// Glide project file (.glide) serialization v1.
// Pure functions, no dependencies, shared by renderer (window.GlideProject)
// and node tests (module.exports).
//
// File shape:
//   { app: 'glide', version: 1, savedAt: <ISO string>, name: <string>,
//     media: { kind: 'demo'|'recording'|'imported', file, camFile, audioFile,
//              originalName, durationMs, srcW, srcH, cursorMode,
//              hasCam, hasAudio },
//     edit: { ... } }              // opaque editor state, JSON-safe clone
//
// Media file fields are file names (relative to the project's media folder)
// or null. durationMs/srcW/srcH are 0 when unknown. cursorMode defaults to
// 'single' (safe: never redraw over a baked-in cursor). hasCam/hasAudio default from camFile/audioFile presence.
//
// The edit blob is deep-cloned into JSON-safe data: Sets become arrays,
// Maps become plain objects (keys stringified, so a Map of click-time ->
// zoom strength survives as { "1234": 1.8 }), functions/undefined/symbols
// are stripped (null inside arrays, to keep indices), non-finite numbers
// become null, Dates become ISO strings, and circular references are
// dropped (omitted in objects, null in arrays) instead of throwing.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideProject = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROJECT_VERSION = 1;
  var MEDIA_KINDS = ['demo', 'recording', 'imported'];
  var DEFAULT_NAME = 'Untitled';
  // Windows device names: unusable as a file or folder base name, with or
  // without an extension (CON.glide is as reserved as CON).
  var RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

  function isPlainishObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  // ---- normalization ----------------------------------------------------

  function normalizeName(name) {
    if (typeof name !== 'string') return DEFAULT_NAME;
    var trimmed = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
    return trimmed ? trimmed : DEFAULT_NAME;
  }

  function normalizeFileField(v) {
    if (typeof v !== 'string') return null;
    var trimmed = v.trim();
    return (trimmed && trimmed.length <= 1024) ? trimmed : null;
  }

  function normalizeNonNegative(v) {
    return (typeof v === 'number' && isFinite(v) && v > 0) ? Math.round(v) : 0;
  }

  // strictKind: deserialize path — a present-but-unknown kind means the file
  // is corrupt (or from a newer format the version check should have caught),
  // so throw instead of silently pretending it is a demo. Serialize is
  // lenient and defaults, since it only ever sees our own state.
  function normalizeMedia(media, strictKind) {
    var m = isPlainishObject(media) ? media : {};
    var kind = m.kind;
    if (MEDIA_KINDS.indexOf(kind) === -1) {
      if (strictKind && kind !== undefined && kind !== null) {
        throw new Error('Invalid Glide project file: unknown media kind ' +
          JSON.stringify(String(kind)) +
          ' (expected "demo", "recording" or "imported").');
      }
      kind = 'demo';
    }
    var camFile = normalizeFileField(m.camFile);
    var audioFile = normalizeFileField(m.audioFile);
    var musicFile = normalizeFileField(m.musicFile);
    var voiceoverFile = normalizeFileField(m.voiceoverFile);
    var voiceoverFiles = (Array.isArray(m.voiceoverFiles) ? m.voiceoverFiles.slice(0, 500) : [])
      .filter(function (x) { return x && typeof x === 'object' && normalizeFileField(x.file); })
      .map(function (x) { return {
        id: (typeof x.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x.id)) ? x.id : null,
        file: normalizeFileField(x.file) }; });
    return {
      kind: kind,
      file: normalizeFileField(m.file),
      camFile: camFile,
      audioFile: audioFile,
      musicFile: musicFile,
      voiceoverFile: voiceoverFile,
      voiceoverFiles: voiceoverFiles,
      originalName: normalizeFileField(m.originalName),
      durationMs: normalizeNonNegative(m.durationMs),
      srcW: normalizeNonNegative(m.srcW),
      srcH: normalizeNonNegative(m.srcH),
      // 'single' = real cursor baked in, draw nothing extra. Legacy
      // 'hidden'/'chromium' also mean baked-in. Unknown/missing must
      // default to 'single', never 'native': defaulting to native
      // redraws Glide's cursor over the baked one = double cursor.
      cursorMode: m.cursorMode === 'native' ? 'native'
        : m.cursorMode === 'none' ? 'none'
        : m.cursorMode === 'single' || m.cursorMode === 'hidden' || m.cursorMode === 'chromium' ? 'single'
        : kind === 'demo' ? 'native' : 'single',
      hasCam: typeof m.hasCam === 'boolean' ? m.hasCam : camFile !== null,
      hasAudio: typeof m.hasAudio === 'boolean' ? m.hasAudio : audioFile !== null
    };
  }

  // ---- JSON-safe deep clone ---------------------------------------------
  // Returns undefined for values JSON cannot represent (undefined, function,
  // symbol); callers omit those from objects and null them in arrays.

  // v0.16.1 size caps: a crafted .glide must not exhaust renderer memory.
  // Generous vs legit projects (samplesRaw ~60/s of recording; a custom
  // background data URL is the one legitimately huge string).
  var MAX_DEPTH = 12;
  var MAX_NODES = 3000000;
  var MAX_STRING = 20000;
  var MAX_BG_IMAGE = 12000000;
  var ARRAY_CAPS = {
    captionSegments: 10000, annotations: 2000, tracks: 64, clicks: 20000,
    manualZooms: 2000, speedSegments: 2000, cameraSegments: 2000,
    clipSegments: 2000, voiceovers: 500, samplesRaw: 600000, presets: 40,
    peaks: 440, srcVoiceIds: 500,
  };
  var DANGEROUS_KEYS = { __proto__: true, constructor: true, prototype: true };

  function setKey(obj, key, value) {
    if (DANGEROUS_KEYS[key]) return; // never carry prototype-pollution keys
    obj[key] = value;
  }

  function cloneJsonSafe(value, ancestors, depth, budget, keyHint) {
    if (value === null) return null;
    var t = typeof value;
    if (t === 'string') {
      var cap = keyHint === 'bgCustomImage' ? MAX_BG_IMAGE : MAX_STRING;
      return value.length > cap ? value.slice(0, cap) : value;
    }
    if (t === 'boolean') return value;
    if (t === 'number') return isFinite(value) ? value : null;
    if (t !== 'object') return undefined; // undefined/function/symbol/bigint
    if (depth > MAX_DEPTH || budget.nodes-- <= 0) return undefined;

    if (value instanceof Date) {
      var time = value.getTime();
      return isNaN(time) ? null : value.toISOString();
    }
    if (ancestors.indexOf(value) !== -1) return undefined; // circular: drop

    ancestors.push(value);
    var out, i, item;
    if (Array.isArray(value) || value instanceof Set) {
      var items = Array.isArray(value) ? value : Array.from(value);
      var capN = ARRAY_CAPS[keyHint] || 100000;
      if (items.length > capN) items = items.slice(0, capN);
      out = new Array(items.length);
      for (i = 0; i < items.length; i++) {
        item = cloneJsonSafe(items[i], ancestors, depth + 1, budget, null);
        out[i] = item === undefined ? null : item;
      }
    } else if (value instanceof Map) {
      out = {};
      value.forEach(function (v, k) {
        item = cloneJsonSafe(v, ancestors, depth + 1, budget, null);
        if (item !== undefined) setKey(out, String(k).slice(0, 200), item);
      });
    } else {
      out = {};
      var keys = Object.keys(value).slice(0, 500);
      for (i = 0; i < keys.length; i++) {
        if (DANGEROUS_KEYS[keys[i]]) continue;
        item = cloneJsonSafe(value[keys[i]], ancestors, depth + 1, budget, keys[i]);
        if (item !== undefined) setKey(out, keys[i], item);
      }
    }
    ancestors.pop();
    return out;
  }

  function normalizeEdit(edit) {
    if (!isPlainishObject(edit)) return {};
    var cloned = cloneJsonSafe(edit, [], 0, { nodes: MAX_NODES }, null);
    return isPlainishObject(cloned) ? cloned : {};
  }

  // ---- serialize / deserialize ------------------------------------------

  function serializeProject(input) {
    var src = isPlainishObject(input) ? input : {};
    return {
      app: 'glide',
      version: PROJECT_VERSION,
      savedAt: new Date().toISOString(),
      name: normalizeName(src.name),
      media: normalizeMedia(src.media, false),
      edit: normalizeEdit(src.edit)
    };
  }

  function deserializeProject(objOrJsonString) {
    var obj = objOrJsonString;
    if (typeof obj === 'string') {
      try {
        obj = JSON.parse(obj);
      } catch (err) {
        throw new Error('Invalid Glide project file: not valid JSON (' +
          (err && err.message ? err.message : 'parse error') + ').');
      }
    }
    if (!isPlainishObject(obj)) {
      throw new Error('Invalid Glide project file: expected a project object.');
    }
    if (obj.app !== 'glide') {
      throw new Error('Invalid Glide project file: expected app "glide", got ' +
        (obj.app === undefined ? 'no app field' : JSON.stringify(String(obj.app))) + '.');
    }
    if (obj.version !== PROJECT_VERSION) {
      throw new Error('Unsupported Glide project version: ' +
        (obj.version === undefined ? 'missing' : JSON.stringify(obj.version)) +
        ' (this version of Glide reads version ' + PROJECT_VERSION + ').');
    }
    if (obj.media !== undefined && obj.media !== null && !isPlainishObject(obj.media)) {
      throw new Error('Invalid Glide project file: media must be an object.');
    }
    if (obj.edit !== undefined && obj.edit !== null && !isPlainishObject(obj.edit)) {
      throw new Error('Invalid Glide project file: edit must be an object.');
    }
    return {
      name: normalizeName(obj.name),
      media: normalizeMedia(obj.media, true),
      edit: normalizeEdit(obj.edit)
    };
  }

  // ---- file / folder names ----------------------------------------------
  // Spaces and illegal characters become hyphens (never kept), so a name can
  // never smuggle in a path separator or traversal. Case and unicode letters
  // are kept in the file name; the folder slug is lowercase ASCII.

  function stripGlideExtension(s) {
    var prev;
    do {
      prev = s;
      s = s.replace(/\.glide\s*$/i, '');
    } while (s !== prev);
    return s;
  }

  function trimEdges(s) {
    return s.replace(/^[-.\s]+/, '').replace(/[-.\s]+$/, '');
  }

  function projectFileName(name) {
    if (typeof name !== 'string') return 'untitled.glide';
    var base = stripGlideExtension(name.trim());
    base = base.replace(/[\u0000-\u001f\u007f<>:"\/\\|?*]/g, '-');
    base = base.replace(/\s+/g, '-');
    base = base.replace(/-{2,}/g, '-');
    base = base.replace(/\.{2,}/g, '.'); // no ".." runs; single dots stay
    base = trimEdges(base);
    if (base.length > 80) base = trimEdges(base.slice(0, 80));
    if (!base) return 'untitled.glide';
    if (RESERVED.test(base)) base += '-project';
    return base + '.glide';
  }

  function mediaFolderName(name) {
    if (typeof name !== 'string') return 'untitled';
    var slug = stripGlideExtension(name.trim());
    // Fold accents to ASCII (é -> e) where the platform supports it.
    if (typeof slug.normalize === 'function') {
      slug = slug.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    slug = slug.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    slug = trimEdges(slug);
    if (slug.length > 60) slug = trimEdges(slug.slice(0, 60));
    if (!slug) return 'untitled';
    if (RESERVED.test(slug)) slug += '-project';
    return slug;
  }

  // ---- dirty check --------------------------------------------------------
  // Stable JSON: object keys sorted at every depth, so key order never
  // counts as a change. Sets compare as sets (member order ignored) and
  // Maps compare as plain objects, so a live snapshot holding a Set/Map
  // matches the array/object it was saved as. Array order still matters.
  // Like JSON.stringify, undefined/function/symbol values are omitted from
  // objects and become null in arrays; a top-level one returns undefined.

  function stableStringify(value) {
    return stableInner(value, []);
  }

  function stableInner(value, ancestors) {
    if (value === null) return 'null';
    var t = typeof value;
    if (t === 'string') return JSON.stringify(value);
    if (t === 'boolean') return value ? 'true' : 'false';
    if (t === 'number') return isFinite(value) ? String(value) : 'null';
    if (t === 'bigint') return String(value);
    if (t !== 'object') return undefined; // undefined/function/symbol

    if (value instanceof Date) {
      var time = value.getTime();
      return isNaN(time) ? 'null' : JSON.stringify(value.toISOString());
    }
    if (ancestors.indexOf(value) !== -1) return 'null'; // circular

    ancestors.push(value);
    var out, i, item;
    if (Array.isArray(value)) {
      var parts = new Array(value.length);
      for (i = 0; i < value.length; i++) {
        item = stableInner(value[i], ancestors);
        parts[i] = item === undefined ? 'null' : item;
      }
      out = '[' + parts.join(',') + ']';
    } else if (value instanceof Set) {
      var members = [];
      value.forEach(function (v) {
        item = stableInner(v, ancestors);
        members.push(item === undefined ? 'null' : item);
      });
      members.sort();
      out = '[' + members.join(',') + ']';
    } else {
      var entries = {};
      if (value instanceof Map) {
        value.forEach(function (v, k) { if (!DANGEROUS_KEYS[String(k)]) setKey(entries, String(k), v); });
      } else {
        var own = Object.keys(value);
        for (i = 0; i < own.length; i++) {
          if (!DANGEROUS_KEYS[own[i]]) setKey(entries, own[i], value[own[i]]);
        }
      }
      var keys = Object.keys(entries).sort();
      var pairs = [];
      for (i = 0; i < keys.length; i++) {
        item = stableInner(entries[keys[i]], ancestors);
        if (item !== undefined) pairs.push(JSON.stringify(keys[i]) + ':' + item);
      }
      out = '{' + pairs.join(',') + '}';
    }
    ancestors.pop();
    return out;
  }

  function isDirty(currentSnapshot, savedSnapshot) {
    return stableStringify(currentSnapshot) !== stableStringify(savedSnapshot);
  }

  return {
    PROJECT_VERSION: PROJECT_VERSION,
    serializeProject: serializeProject,
    deserializeProject: deserializeProject,
    projectFileName: projectFileName,
    mediaFolderName: mediaFolderName,
    isDirty: isDirty,
    stableStringify: stableStringify
  };
});
