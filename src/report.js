// Glide in-app bug reports.
//
// Pure helpers shared by main (require), renderer (window.GlideReport)
// and node tests, same pattern as project-media.js. Privacy contract:
// nothing here runs on a timer or at startup — a report leaves the PC
// only when the user presses Send in the form, and only with the exact
// fields shown in that form (system info is editable/removable there).
// Submission itself happens in the main process over HTTPS to the
// Firestore REST API (collection glide_reports, create-only rules in
// firestore.rules at the repo root). See docs/FIREBASE-REPORTS.md.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COLLECTION = 'glide_reports';
  var SCHEMA_VERSION = 1;
  var SOURCE = 'glide-desktop';
  var DEFAULT_TIMEOUT_MS = 15000;

  // Field caps. firestore.rules enforces the same caps server-side;
  // keep the two in sync (test/report.test.js checks the rules file).
  var LIMITS = {
    title: 120,
    description: 4000,
    steps: 4000,
    contact: 200,
    appVersion: 40,
    windowsVersion: 120,
    gpu: 200,
    ram: 60,
  };
  var REQUIRED = ['title', 'description', 'steps'];
  var SYSTEM_FIELDS = ['appVersion', 'windowsVersion', 'gpu', 'ram'];

  // Strip control characters (keep \n and \t), normalize line endings,
  // trim. Returns null for non-strings so callers can reject wrong types
  // instead of silently stringifying whatever the renderer sent.
  function cleanText(value) {
    if (typeof value !== 'string') return null;
    return value
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim();
  }
  function cleanLine(value) {
    var s = cleanText(value);
    return s === null ? null : s.replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ');
  }

  // Validate + normalize a report from the form / IPC payload.
  // Unknown fields are dropped (allowlist). Over-limit text is rejected,
  // never silently truncated. Empty optional/system fields are omitted
  // from the normalized report, so removing a system field in the form
  // really removes it from what is sent.
  // -> { ok, errors: {field: message}, report|null }
  function validateReport(input) {
    var errors = {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, errors: { report: 'Report must be an object.' }, report: null };
    }
    var report = { system: {} };

    REQUIRED.forEach(function (field) {
      var raw = input[field];
      var value = field === 'title' ? cleanLine(raw) : cleanText(raw);
      if (value === null) {
        errors[field] = field === 'title' ? 'Title is required.'
          : field === 'description' ? 'Description is required.'
          : 'Steps to reproduce are required.';
      } else if (!value) {
        errors[field] = field === 'title' ? 'Title is required.'
          : field === 'description' ? 'Description is required.'
          : 'Steps to reproduce are required (write "always happens" if there are no specific steps).';
      } else if (value.length > LIMITS[field]) {
        errors[field] = 'Too long — maximum ' + LIMITS[field] + ' characters (yours is ' + value.length + ').';
      } else {
        report[field] = value;
      }
    });

    if (input.contact !== undefined && input.contact !== null && input.contact !== '') {
      var contact = cleanLine(input.contact);
      if (contact === null) errors.contact = 'Contact must be text.';
      else if (contact.length > LIMITS.contact) {
        errors.contact = 'Too long — maximum ' + LIMITS.contact + ' characters.';
      } else if (contact.indexOf('@') !== -1 &&
                 !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
        errors.contact = 'That email address does not look valid — fix it or leave contact blank.';
      } else if (contact) {
        report.contact = contact;
      }
    }

    var system = (input.system && typeof input.system === 'object' && !Array.isArray(input.system))
      ? input.system : {};
    SYSTEM_FIELDS.forEach(function (field) {
      var raw = system[field];
      if (raw === undefined || raw === null || raw === '') return; // removed by user
      var value = cleanLine(raw);
      if (value === null) errors[field] = 'System info must be text.';
      else if (value.length > LIMITS[field]) {
        errors[field] = 'Too long — maximum ' + LIMITS[field] + ' characters. Shorten or clear this field.';
      } else if (value) {
        report.system[field] = value;
      }
    });

    var ok = Object.keys(errors).length === 0;
    return { ok: ok, errors: errors, report: ok ? report : null };
  }

  // ---- config gating -------------------------------------------------
  // Empty or placeholder-looking values mean "not configured": the form
  // must say so and offer copy-text instead of a fake Send.
  function isPlaceholder(value) {
    if (typeof value !== 'string') return true;
    var v = value.trim();
    if (!v) return true;
    return /^(your[-_ ]|placeholder|todo|xxx+|example|changeme)/i.test(v) ||
      v.indexOf('YOUR_') === 0;
  }
  // Firebase project IDs: 6-30 chars, lowercase letters/digits/hyphens,
  // start with a letter, don't end with a hyphen.
  function validProjectId(v) {
    return typeof v === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v.trim());
  }
  function validApiKey(v) {
    return typeof v === 'string' && /^[A-Za-z0-9_-]{20,200}$/.test(v.trim());
  }
  function validDatabaseId(v) {
    return v === '(default)' ||
      (typeof v === 'string' && /^[a-z][a-z0-9-]{0,62}$/.test(v.trim()));
  }

  // -> { configured, missing: [], invalid: [], firebase: {projectId, apiKey, databaseId} }
  function checkConfig(config) {
    var fb = (config && typeof config === 'object' && config.firebase &&
      typeof config.firebase === 'object') ? config.firebase : {};
    var missing = [], invalid = [];
    var projectId = typeof fb.projectId === 'string' ? fb.projectId.trim() : '';
    var apiKey = typeof fb.apiKey === 'string' ? fb.apiKey.trim() : '';
    var databaseId = (typeof fb.databaseId === 'string' && fb.databaseId.trim())
      ? fb.databaseId.trim() : '(default)';
    if (isPlaceholder(projectId)) missing.push('projectId');
    else if (!validProjectId(projectId)) invalid.push('projectId');
    if (isPlaceholder(apiKey)) missing.push('apiKey');
    else if (!validApiKey(apiKey)) invalid.push('apiKey');
    if (!validDatabaseId(databaseId)) invalid.push('databaseId');
    return {
      configured: missing.length === 0 && invalid.length === 0,
      missing: missing,
      invalid: invalid,
      firebase: { projectId: projectId, apiKey: apiKey, databaseId: databaseId },
    };
  }

  function firestoreUrl(firebase) {
    var db = firebase.databaseId === '(default)'
      ? '(default)' : encodeURIComponent(firebase.databaseId);
    return 'https://firestore.googleapis.com/v1/projects/' +
      encodeURIComponent(firebase.projectId) + '/databases/' + db +
      '/documents/' + COLLECTION + '?key=' + encodeURIComponent(firebase.apiKey);
  }

  // Firestore REST document body. Flat string fields + server-checked
  // metadata; empty optional fields are omitted entirely.
  function buildFirestoreBody(report, createdAtIso) {
    var fields = {
      title: { stringValue: report.title },
      description: { stringValue: report.description },
      steps: { stringValue: report.steps },
      source: { stringValue: SOURCE },
      schemaVersion: { integerValue: String(SCHEMA_VERSION) },
      createdAt: { timestampValue: createdAtIso },
    };
    if (report.contact) fields.contact = { stringValue: report.contact };
    SYSTEM_FIELDS.forEach(function (field) {
      if (report.system && report.system[field]) {
        fields[field] = { stringValue: report.system[field] };
      }
    });
    return { fields: fields };
  }

  // Plain-text version for the copy fallback (also what a user can paste
  // into GitHub/email when the backend is not configured or send fails).
  function formatReportText(report) {
    var lines = [
      'Glide bug report',
      'Title: ' + report.title,
      '',
      'Description:',
      report.description,
      '',
      'Steps to reproduce:',
      report.steps,
    ];
    if (report.contact) lines.push('', 'Contact: ' + report.contact);
    var sys = report.system || {};
    var labels = {
      appVersion: 'Glide version', windowsVersion: 'Windows version',
      gpu: 'GPU', ram: 'RAM',
    };
    var sysLines = SYSTEM_FIELDS.filter(function (f) { return sys[f]; })
      .map(function (f) { return labels[f] + ': ' + sys[f]; });
    if (sysLines.length) lines.push('', 'System info:', sysLines.join('\n'));
    return lines.join('\n');
  }

  function plainSnippet(value, max) {
    var s = cleanLine(typeof value === 'string' ? value : '') || '';
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  // Submit one report. fetchImpl is injected (main passes Electron
  // net.fetch; tests pass fakes) so this stays testable and the renderer
  // never talks to Firestore directly.
  // Exact outcomes, never fake success:
  //   { ok:true, id }                                  — Firestore created the doc
  //   { ok:false, code:'not-configured', error }       — no request was made
  //   { ok:false, code:'invalid', errors, error }      — no request was made
  //   { ok:false, code:'http', status, error }         — Firestore rejected it
  //   { ok:false, code:'network'|'timeout', error }    — request did not complete
  //   { ok:false, code:'bad-response', status, error } — 2xx but no document id
  function submitReport(opts) {
    opts = opts || {};
    var checked = checkConfig(opts.config);
    if (!checked.configured) {
      var parts = [];
      if (checked.missing.length) parts.push('missing ' + checked.missing.join(', '));
      if (checked.invalid.length) parts.push('invalid ' + checked.invalid.join(', '));
      return Promise.resolve({
        ok: false, code: 'not-configured',
        error: 'Bug report backend is not configured in this build (' +
          parts.join('; ') + ' in src/report-config.js). Nothing was sent.',
      });
    }
    var verdict = validateReport(opts.report);
    if (!verdict.ok) {
      var first = Object.keys(verdict.errors)[0];
      return Promise.resolve({
        ok: false, code: 'invalid', errors: verdict.errors,
        error: verdict.errors[first],
      });
    }
    if (typeof opts.fetchImpl !== 'function') {
      return Promise.resolve({
        ok: false, code: 'network',
        error: 'No network transport available in the main process. Nothing was sent.',
      });
    }
    var now = typeof opts.now === 'function' ? opts.now() : new Date();
    var body = JSON.stringify(buildFirestoreBody(verdict.report, now.toISOString()));
    var timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timedOut = false;
    var timer = controller ? setTimeout(function () {
      timedOut = true;
      try { controller.abort(); } catch (_) {}
    }, timeoutMs) : null;

    return Promise.resolve()
      .then(function () {
        return opts.fetchImpl(firestoreUrl(checked.firebase), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          redirect: 'manual', // Firestore REST must not redirect; a 3xx is a failure
          signal: controller ? controller.signal : undefined,
        });
      })
      .then(function (res) {
        var status = res && typeof res.status === 'number' ? res.status : 0;
        var readText = (res && typeof res.text === 'function')
          ? res.text().catch(function () { return ''; })
          : Promise.resolve('');
        return readText.then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(String(text).slice(0, 65536)) : null; } catch (_) {}
          if (status >= 200 && status < 300) {
            var name = data && typeof data.name === 'string' ? data.name : '';
            var id = name.split('/').pop();
            if (name && id && name.indexOf('/documents/' + COLLECTION + '/') !== -1) {
              return { ok: true, id: id };
            }
            return {
              ok: false, code: 'bad-response', status: status,
              error: 'Firestore replied HTTP ' + status +
                ' without a document id, so the report cannot be confirmed as saved.',
            };
          }
          var fsErr = data && data.error && typeof data.error === 'object' ? data.error : null;
          var detail = fsErr
            ? plainSnippet(String(fsErr.status || ''), 60) +
              (fsErr.message ? ': ' + plainSnippet(String(fsErr.message), 300) : '')
            : plainSnippet(String(text || ''), 300);
          return {
            ok: false, code: 'http', status: status,
            error: 'Firestore rejected the report (HTTP ' + status +
              (detail ? ' ' + detail : '') + '). Nothing was saved.',
          };
        });
      })
      .catch(function (err) {
        if (timedOut) {
          return {
            ok: false, code: 'timeout',
            error: 'Sending timed out after ' + Math.round(timeoutMs / 1000) +
              's — check your internet connection. The report was not confirmed as sent.',
          };
        }
        return {
          ok: false, code: 'network',
          error: 'Could not reach Firestore (' +
            plainSnippet(String((err && err.message) || err || 'network error'), 200) +
            '). Nothing was sent.',
        };
      })
      .then(function (result) {
        if (timer) clearTimeout(timer);
        return result;
      });
  }

  return {
    COLLECTION: COLLECTION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    SOURCE: SOURCE,
    LIMITS: LIMITS,
    REQUIRED: REQUIRED,
    SYSTEM_FIELDS: SYSTEM_FIELDS,
    cleanText: cleanText,
    cleanLine: cleanLine,
    validateReport: validateReport,
    checkConfig: checkConfig,
    firestoreUrl: firestoreUrl,
    buildFirestoreBody: buildFirestoreBody,
    formatReportText: formatReportText,
    submitReport: submitReport,
  };
});
