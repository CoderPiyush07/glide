'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { downloadInstallerAsset, isRedirectHiddenError } = require('../src/update-download');
const updateCore = require('../src/update');

const PAYLOAD = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(1024, 7)]);
const ASSET = {
  name: 'Glide-Setup-0.17.2.exe',
  size: PAYLOAD.length,
  url: 'https://github.com/CoderPiyush07/glide/releases/download/v0.17.2/Glide-Setup-0.17.2.exe',
};
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'glide-upd-')); }
function fakeHttps(hops) {
  // hops: [{status, location?}...] last serves PAYLOAD
  let i = 0;
  return (url, opts, cb) => {
    const hop = hops[Math.min(i++, hops.length - 1)];
    const res = hop.location
      ? Object.assign(new Readable({ read() { this.push(null); } }),
          { statusCode: hop.status, headers: { location: hop.location } })
      : Object.assign(Readable.from([PAYLOAD]),
          { statusCode: 200, headers: { 'content-length': String(PAYLOAD.length) } });
    const req = new Readable({ read() {} });
    req.setTimeout = () => {};
    process.nextTick(() => cb(res));
    return req;
  };
}

test('redirect-hidden error detection', () => {
  assert.ok(isRedirectHiddenError(new Error('Redirect was cancelled')));
  assert.ok(!isRedirectHiddenError(new Error('ECONNRESET')));
});

test('allowlist: github + signed CDN hosts only', () => {
  assert.ok(updateCore.isValidAssetRedirectUrl(ASSET.url));
  assert.ok(updateCore.isValidAssetRedirectUrl(
    'https://release-assets.githubusercontent.com/github-production-release-asset/1/x?sig=abc'));
  assert.ok(updateCore.isValidAssetRedirectUrl(
    'https://objects.githubusercontent.com/github-production-release-asset/1/x?sig=abc'));
  assert.ok(!updateCore.isValidAssetRedirectUrl('https://evil.example.com/x.exe'));
  assert.ok(!updateCore.isValidAssetRedirectUrl(
    'http://release-assets.githubusercontent.com/x'));
});

test('net.fetch "Redirect was cancelled" falls back to https and downloads', async () => {
  const dir = tmpDir();
  const dest = await downloadInstallerAsset({
    asset: ASSET, destDir: dir,
    fetchImpl: async () => { throw new Error('Redirect was cancelled'); },
    httpsGet: fakeHttps([
      { status: 302, location: 'https://release-assets.githubusercontent.com/github-production-release-asset/1/x?sig=abc' },
      { status: 200 },
    ]),
  });
  assert.strictEqual(fs.statSync(dest).size, PAYLOAD.length);
  assert.strictEqual(fs.readFileSync(dest).subarray(0, 2).toString(), 'MZ');
});

test('opaque redirect falls back to https', async () => {
  const dir = tmpDir();
  const dest = await downloadInstallerAsset({
    asset: ASSET, destDir: dir,
    fetchImpl: async () => ({ status: 0, type: 'opaqueredirect', body: null,
      headers: { get: () => null } }),
    httpsGet: fakeHttps([{ status: 200 }]),
  });
  assert.strictEqual(fs.statSync(dest).size, PAYLOAD.length);
});

test('https hop to non-GitHub host is blocked', async () => {
  await assert.rejects(downloadInstallerAsset({
    asset: ASSET, destDir: tmpDir(),
    fetchImpl: async () => { throw new Error('Redirect was cancelled'); },
    httpsGet: fakeHttps([
      { status: 302, location: 'https://evil.example.com/x.exe' },
      { status: 200 },
    ]),
  }), /non-GitHub host/);
});

test('real network failure still names download stage', async () => {
  await assert.rejects(downloadInstallerAsset({
    asset: ASSET, destDir: tmpDir(),
    fetchImpl: async () => { throw new Error('ECONNRESET'); },
  }), (e) => e.stage === 'download' && /ECONNRESET/.test(e.message));
});
