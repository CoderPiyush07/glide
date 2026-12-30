// In-app bug reports: payload validation, config gating (placeholder
// config must never fake a send), Firestore REST body/URL, exact
// success/failure outcomes, and static wiring (UI buttons, IPC sender
// validation via handleMain, renderer never talks to Firestore).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const Report = require('../src/report.js');
const shippedConfig = require('../src/report-config.js');

const src = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
const root = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

const GOOD = {
  title: 'Export freezes at 90%',
  description: 'Export bar stops at 90% and never finishes.',
  steps: '1. Record full screen\n2. Export 1080p60',
  contact: 'user@example.com',
  system: {
    appVersion: '0.16.3',
    windowsVersion: 'Windows 11 (build 22631, x64)',
    gpu: 'NVIDIA GeForce GTX 1650',
    ram: '16 GB',
  },
};
const CONFIGURED = { firebase: { projectId: 'glide-app-12345', apiKey: 'AIzaSyDUMMYKEY1234567890abcd', databaseId: '(default)' } };

// ---------- payload validation ----------

test('validateReport: good report passes, unknown fields dropped', () => {
  const v = Report.validateReport({ ...GOOD, evil: 'x', system: { ...GOOD.system, mac: 'aa:bb' } });
  assert.equal(v.ok, true);
  assert.equal(v.report.evil, undefined);
  assert.equal(v.report.system.mac, undefined);
  assert.equal(v.report.title, GOOD.title);
});

test('validateReport: title/description/steps required, contact optional', () => {
  for (const field of ['title', 'description', 'steps']) {
    const v = Report.validateReport({ ...GOOD, [field]: '   ' });
    assert.equal(v.ok, false, field);
    assert.ok(v.errors[field], field);
  }
  const noContact = { ...GOOD }; delete noContact.contact;
  assert.equal(Report.validateReport(noContact).ok, true);
  assert.equal(Report.validateReport({ ...GOOD, contact: '' }).report.contact, undefined);
});

test('validateReport: over-limit rejected per field, never truncated', () => {
  for (const [field, max] of [['title', 120], ['description', 4000], ['steps', 4000], ['contact', 200]]) {
    const v = Report.validateReport({ ...GOOD, [field]: 'x'.repeat(max + 1) });
    assert.equal(v.ok, false, field);
    assert.match(v.errors[field], new RegExp(String(max)));
  }
  const sys = Report.validateReport({ ...GOOD, system: { gpu: 'x'.repeat(201) } });
  assert.equal(sys.ok, false);
  assert.ok(sys.errors.gpu);
});

test('validateReport: wrong types rejected, control chars stripped', () => {
  assert.equal(Report.validateReport(null).ok, false);
  assert.equal(Report.validateReport('nope').ok, false);
  assert.equal(Report.validateReport({ ...GOOD, title: 42 }).ok, false);
  assert.equal(Report.validateReport({ ...GOOD, system: { ram: 16 } }).ok, false);
  const v = Report.validateReport({ ...GOOD, title: 'a\u0000b\u001fc', description: 'x\r\ny' });
  assert.equal(v.ok, true);
  assert.equal(v.report.title, 'abc');
  assert.equal(v.report.description, 'x\ny');
});

test('validateReport: contact email checked only when it looks like one', () => {
  assert.equal(Report.validateReport({ ...GOOD, contact: 'not-an-email@' }).ok, false);
  assert.equal(Report.validateReport({ ...GOOD, contact: '@somehandle' }).ok, false);
  assert.equal(Report.validateReport({ ...GOOD, contact: 'discord: somehandle' }).ok, true);
});

test('validateReport: cleared system fields are omitted, not sent empty', () => {
  const v = Report.validateReport({ ...GOOD, system: { appVersion: '0.16.3', gpu: '', ram: '  ' } });
  assert.equal(v.ok, true);
  assert.deepEqual(v.report.system, { appVersion: '0.16.3' });
  const body = Report.buildFirestoreBody(v.report, '2026-12-31T00:00:00.000Z');
  assert.equal(body.fields.gpu, undefined);
  assert.equal(body.fields.ram, undefined);
});

// ---------- config gating ----------

test('checkConfig: shipped placeholder shape is gated, values are strings', () => {
  assert.equal(typeof shippedConfig.firebase.projectId, 'string');
  assert.equal(typeof shippedConfig.firebase.apiKey, 'string');
  // Empty/placeholder in either value => not configured.
  for (const cfg of [
    null, {}, { firebase: {} },
    { firebase: { projectId: '', apiKey: '' } },
    { firebase: { projectId: 'YOUR_PROJECT_ID', apiKey: 'AIzaSyDUMMYKEY1234567890abcd' } },
    { firebase: { projectId: 'glide-app-12345', apiKey: 'placeholder' } },
    { firebase: { projectId: 'Glide App!', apiKey: 'AIzaSyDUMMYKEY1234567890abcd' } },
    { firebase: { projectId: 'glide-app-12345', apiKey: 'short' } },
    { firebase: { projectId: 'glide-app-12345', apiKey: 'AIzaSyDUMMYKEY1234567890abcd', databaseId: 'Bad DB!' } },
  ]) {
    assert.equal(Report.checkConfig(cfg).configured, false, JSON.stringify(cfg));
  }
  assert.equal(Report.checkConfig(CONFIGURED).configured, true);
  const named = { firebase: { ...CONFIGURED.firebase, databaseId: 'reports-db' } };
  assert.equal(Report.checkConfig(named).configured, true);
});

test('submitReport: unconfigured config makes NO request and never fakes success', async () => {
  let calls = 0;
  const res = await Report.submitReport({
    config: { firebase: { projectId: '', apiKey: '' } },
    report: GOOD,
    fetchImpl: async () => { calls++; throw new Error('must not be called'); },
  });
  assert.equal(calls, 0);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'not-configured');
  assert.match(res.error, /not configured/);
  assert.match(res.error, /Nothing was sent/);
});

test('submitReport: invalid payload makes NO request', async () => {
  let calls = 0;
  const res = await Report.submitReport({
    config: CONFIGURED,
    report: { title: '', description: '', steps: '' },
    fetchImpl: async () => { calls++; },
  });
  assert.equal(calls, 0);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'invalid');
  assert.ok(res.errors.title);
});

// ---------- Firestore REST shape ----------

test('firestoreUrl: glide_reports collection, encoded key, database id', () => {
  const url = Report.firestoreUrl(Report.checkConfig(CONFIGURED).firebase);
  assert.equal(url,
    'https://firestore.googleapis.com/v1/projects/glide-app-12345/databases/(default)/documents/glide_reports?key=AIzaSyDUMMYKEY1234567890abcd');
});

test('buildFirestoreBody: flat typed fields + pinned metadata', () => {
  const { report } = Report.validateReport(GOOD);
  const body = Report.buildFirestoreBody(report, '2026-12-31T01:02:03.000Z');
  assert.deepEqual(body.fields.title, { stringValue: GOOD.title });
  assert.deepEqual(body.fields.gpu, { stringValue: 'NVIDIA GeForce GTX 1650' });
  assert.deepEqual(body.fields.source, { stringValue: 'glide-desktop' });
  assert.deepEqual(body.fields.schemaVersion, { integerValue: '1' });
  assert.deepEqual(body.fields.createdAt, { timestampValue: '2026-12-31T01:02:03.000Z' });
});

// ---------- exact submit outcomes ----------

function fakeFetch(status, bodyText, capture) {
  return async (url, opts) => {
    if (capture) { capture.url = url; capture.opts = opts; }
    return { status, text: async () => bodyText };
  };
}

test('submitReport: 200 with document name => ok with id, POST JSON body', async () => {
  const capture = {};
  const name = 'projects/glide-app-12345/databases/(default)/documents/glide_reports/AbC123xYz';
  const res = await Report.submitReport({
    config: CONFIGURED, report: GOOD,
    fetchImpl: fakeFetch(200, JSON.stringify({ name }), capture),
    now: () => new Date('2026-12-31T01:02:03.000Z'),
  });
  assert.deepEqual(res, { ok: true, id: 'AbC123xYz' });
  assert.equal(capture.opts.method, 'POST');
  assert.equal(capture.opts.redirect, 'manual');
  const sent = JSON.parse(capture.opts.body);
  assert.equal(sent.fields.title.stringValue, GOOD.title);
  assert.equal(sent.fields.createdAt.timestampValue, '2026-12-31T01:02:03.000Z');
});

test('submitReport: 403 Firestore error => exact failure, not success', async () => {
  const body = JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Missing or insufficient permissions.' } });
  const res = await Report.submitReport({
    config: CONFIGURED, report: GOOD, fetchImpl: fakeFetch(403, body),
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'http');
  assert.equal(res.status, 403);
  assert.match(res.error, /PERMISSION_DENIED/);
  assert.match(res.error, /Nothing was saved/);
});

test('submitReport: redirect / 2xx without document id => failure, never fake success', async () => {
  const redir = await Report.submitReport({
    config: CONFIGURED, report: GOOD, fetchImpl: fakeFetch(302, ''),
  });
  assert.equal(redir.ok, false);
  assert.equal(redir.code, 'http');
  const noId = await Report.submitReport({
    config: CONFIGURED, report: GOOD, fetchImpl: fakeFetch(200, '{}'),
  });
  assert.equal(noId.ok, false);
  assert.equal(noId.code, 'bad-response');
  const wrongColl = await Report.submitReport({
    config: CONFIGURED, report: GOOD,
    fetchImpl: fakeFetch(200, JSON.stringify({ name: 'projects/p/databases/(default)/documents/other/xyz' })),
  });
  assert.equal(wrongColl.ok, false);
});

test('submitReport: network throw and timeout are named exactly', async () => {
  const net = await Report.submitReport({
    config: CONFIGURED, report: GOOD,
    fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND firestore.googleapis.com'); },
  });
  assert.equal(net.ok, false);
  assert.equal(net.code, 'network');
  assert.match(net.error, /ENOTFOUND/);

  const slow = await Report.submitReport({
    config: CONFIGURED, report: GOOD, timeoutMs: 30,
    fetchImpl: (url, opts) => new Promise((_, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
    }),
  });
  assert.equal(slow.ok, false);
  assert.equal(slow.code, 'timeout');
  assert.match(slow.error, /not confirmed as sent/);
});

// ---------- copy fallback text ----------

test('formatReportText: includes present fields, omits cleared ones', () => {
  const { report } = Report.validateReport({ ...GOOD, system: { appVersion: '0.16.3' } });
  const text = Report.formatReportText(report);
  assert.match(text, /Title: Export freezes/);
  assert.match(text, /Steps to reproduce:/);
  assert.match(text, /Contact: user@example\.com/);
  assert.match(text, /Glide version: 0\.16\.3/);
  assert.doesNotMatch(text, /GPU:/);
  assert.doesNotMatch(text, /RAM:/);
});

// ---------- rules + docs ----------

test('firestore.rules: create-only glide_reports, caps match LIMITS', () => {
  const rules = root('firestore.rules');
  assert.match(rules, /match \/glide_reports\/\{reportId\}/);
  assert.match(rules, /allow create: if validReport\(request\.resource\.data\)/);
  assert.match(rules, /allow read, update, delete: if false/);
  assert.match(rules, /allow read, write: if false/); // catch-all deny
  for (const cap of [Report.LIMITS.title, Report.LIMITS.description, Report.LIMITS.contact,
                     Report.LIMITS.appVersion, Report.LIMITS.windowsVersion,
                     Report.LIMITS.gpu, Report.LIMITS.ram]) {
    assert.ok(rules.includes(String(cap)), 'rules cap ' + cap);
  }
  assert.match(rules, /hasOnly/);
  assert.match(rules, /hasAll/);
  const docs = root('docs/FIREBASE-REPORTS.md');
  assert.match(docs, /report-config\.js/);
  assert.match(docs, /glide_reports/);
  assert.match(docs, /firestore\.rules/);
});

// ---------- static wiring ----------

test('wiring: buttons in header/help/settings, modal fields, script loaded', () => {
  const html = src('index.html');
  for (const id of ['hdrReport', 'helpReport', 'settingsReport', 'reportSheet',
                    'reportTitle', 'reportDescription', 'reportSteps', 'reportContact',
                    'reportAppVersion', 'reportWindowsVersion', 'reportGpu', 'reportRam',
                    'reportSend', 'reportCopy', 'reportBackendNote', 'reportStatus']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.indexOf('report.js') < html.indexOf('app.js'));
  assert.match(src('icons.js'), /bug:/);
});

test('wiring: IPC via handleMain sender validation, preload bridge, main-only network', () => {
  const main = src('main.js');
  assert.match(main, /handleMain\('glide:report-context'/);
  assert.match(main, /handleMain\('glide:report-submit'/);
  assert.match(main, /require\('\.\/report-config'\)/);
  assert.match(main, /bugReport\.submitReport/);
  const preload = src('preload.js');
  assert.match(preload, /reportContext:.*glide:report-context/);
  assert.match(preload, /reportSubmit:.*glide:report-submit/);
  // Renderer must not talk to Firestore directly.
  assert.doesNotMatch(src('app.js'), /firestore\.googleapis\.com/);
  assert.doesNotMatch(src('index.html'), /firestore\.googleapis\.com/);
});
