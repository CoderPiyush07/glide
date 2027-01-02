// Auto-update core: version compare, installer asset picking, GitHub
// URL validation, installed-vs-portable detection, plus static wiring
// asserts (main IPC via handleMain, banner/settings UI, NSIS marker).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const U = require('../src/update');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const asset = (name, size, url, extra) => Object.assign({
  name, size: size === undefined ? 180_000_000 : size, state: 'uploaded',
  browser_download_url: url ||
    `https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/${name}`,
}, extra || {});
const release = (extra) => Object.assign({
  tag_name: 'v0.17.0', draft: false, prerelease: false,
  html_url: 'https://github.com/CoderPiyush07/glide/releases/tag/v0.17.0',
  published_at: '2026-12-31T00:00:00Z',
  assets: [asset('Glide-Setup-0.17.0.exe'), asset('Glide-Windows.zip')],
}, extra || {});

test('version parse/compare: v-prefix, ordering, prerelease, junk', () => {
  assert.equal(U.parseVersion('v0.16.3').text, '0.16.3');
  assert.equal(U.parseVersion('1.0.0+build5').text, '1.0.0');
  assert.equal(U.parseVersion('0.16'), null);
  assert.equal(U.parseVersion('v0.16.x'), null);
  assert.equal(U.parseVersion(''), null);
  assert.equal(U.parseVersion(null), null);
  assert.equal(U.compareVersions('0.17.0', '0.16.3'), 1);
  assert.equal(U.compareVersions('0.16.3', '0.16.3'), 0);
  assert.equal(U.compareVersions('v0.16.2', '0.16.3'), -1);
  assert.equal(U.compareVersions('1.0.0', '0.99.99'), 1);
  assert.equal(U.compareVersions('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(U.compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1);
  assert.equal(U.compareVersions('junk', '1.0.0'), null);
  assert.equal(U.isUpdateAvailable('0.16.3', '0.17.0'), true);
  assert.equal(U.isUpdateAvailable('0.17.0', '0.17.0'), false);
  assert.equal(U.isUpdateAvailable('0.17.1', '0.17.0'), false);
});

test('asset URL validation: only this repo Glide-Setup asset', () => {
  const good = 'https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe';
  assert.equal(U.isValidReleaseAssetUrl(good), true);
  assert.equal(U.isValidReleaseAssetUrl(good, 'Glide-Setup-0.17.0.exe'), true);
  assert.equal(U.isValidReleaseAssetUrl(good, 'Glide-Setup-0.16.0.exe'), false);
  for (const bad of [
    'http://github.com/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com.evil.example/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com/SomeoneElse/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com/CoderPiyush07/other/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/evil.exe',
    'https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe?x=1',
    'https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe#frag',
    'https://user@github.com/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com:8443/CoderPiyush07/glide/releases/download/v0.17.0/Glide-Setup-0.17.0.exe',
    'https://github.com/CoderPiyush07/glide/releases/download/v0.17.0/%47lide-Setup-0.17.0.exe',
    'https://api.github.com/repos/CoderPiyush07/glide/releases/assets/1',
    '', null, 42,
  ]) assert.equal(U.isValidReleaseAssetUrl(bad), false, String(bad));
});

test('release page + redirect URL validation', () => {
  assert.equal(U.isValidReleasePageUrl('https://github.com/CoderPiyush07/glide/releases/tag/v0.17.0'), true);
  assert.equal(U.isValidReleasePageUrl('https://github.com/CoderPiyush07/glide/releases'), true);
  assert.equal(U.isValidReleasePageUrl('https://github.com/CoderPiyush07/glide'), false);
  assert.equal(U.isValidReleasePageUrl('https://evil.example/CoderPiyush07/glide/releases/tag/v1'), false);
  assert.equal(U.isValidAssetRedirectUrl('https://release-assets.githubusercontent.com/github-production-release-asset/1/abc?sig=x'), true);
  assert.equal(U.isValidAssetRedirectUrl('https://objects.githubusercontent.com/github-production-release-asset/1/abc?sig=x'), true);
  assert.equal(U.isValidAssetRedirectUrl('https://evil.githubusercontent.com/x'), false);
  assert.equal(U.isValidAssetRedirectUrl('http://release-assets.githubusercontent.com/x'), false);
  assert.equal(U.isValidAssetRedirectUrl('https://github.com/SomeoneElse/glide/releases/download/v1/Glide-Setup-1.0.0.exe'), false);
});

test('asset pick: exact version wins, junk/ambiguous rejected', () => {
  const picked = U.pickInstallerAsset(release({
    assets: [asset('Glide-Windows.zip'), asset('Glide-Setup-0.16.0.exe'),
      asset('Glide-Setup-0.17.0.exe')],
  }), '0.17.0');
  assert.equal(picked.name, 'Glide-Setup-0.17.0.exe');
  assert.equal(picked.size, 180_000_000);
  // No exact match but one unambiguous installer: usable.
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.1.exe')],
  }), '0.17.0').name, 'Glide-Setup-0.17.1.exe');
  // Ambiguous non-matching installers: never guess.
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.1.exe'), asset('Glide-Setup-0.17.2.exe')],
  }), '0.17.0'), null);
  // Bad URL / zero size / not uploaded / oversize are all skipped.
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.0.exe', 100, 'https://evil.example/Glide-Setup-0.17.0.exe')],
  }), '0.17.0'), null);
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.0.exe', 0)],
  }), '0.17.0'), null);
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.0.exe', U.MAX_INSTALLER_BYTES + 1)],
  }), '0.17.0'), null);
  assert.equal(U.pickInstallerAsset(release({
    assets: [asset('Glide-Setup-0.17.0.exe', 100, undefined, { state: 'starter' })],
  }), '0.17.0'), null);
  assert.equal(U.pickInstallerAsset({ assets: 'nope' }, '0.17.0'), null);
  assert.equal(U.pickInstallerAsset(null, '0.17.0'), null);
});

test('parseRelease: update / up-to-date / draft / malformed (stage=check)', () => {
  const up = U.parseRelease(release(), '0.16.3');
  assert.equal(up.updateAvailable, true);
  assert.equal(up.latestVersion, '0.17.0');
  assert.equal(up.asset.name, 'Glide-Setup-0.17.0.exe');
  assert.equal(up.releaseUrl, 'https://github.com/CoderPiyush07/glide/releases/tag/v0.17.0');
  assert.equal(U.parseRelease(release(), '0.17.0').updateAvailable, false);
  assert.equal(U.parseRelease(release({ draft: true }), '0.16.3').eligible, false);
  assert.equal(U.parseRelease(release({ prerelease: true }), '0.16.3').updateAvailable, false);
  // Untrusted html_url falls back to a constructed repo URL.
  assert.equal(U.parseRelease(release({ html_url: 'https://evil.example/x' }), '0.16.3').releaseUrl,
    'https://github.com/CoderPiyush07/glide/releases/tag/v0.17.0');
  // Missing installer asset: still an update (portable opens the page).
  const noAsset = U.parseRelease(release({ assets: [asset('Glide-Windows.zip')] }), '0.16.3');
  assert.equal(noAsset.updateAvailable, true);
  assert.equal(noAsset.asset, null);
  for (const bad of [null, [], 'x', release({ tag_name: 'nightly' }), release({ tag_name: '' })]) {
    assert.throws(() => U.parseRelease(bad, '0.16.3'),
      (e) => e.stage === 'check', JSON.stringify(bad));
  }
});

test('installed vs portable detection', () => {
  const local = 'C:\\Users\\p\\AppData\\Local';
  assert.equal(U.detectInstallKind({ markerExists: true, exePath: 'D:\\Apps\\Glide\\Glide.exe', localAppData: local }), 'installed');
  assert.equal(U.detectInstallKind({ markerExists: false, exePath: `${local}\\Programs\\Glide\\Glide.exe`, localAppData: local }), 'installed');
  assert.equal(U.detectInstallKind({ markerExists: false, exePath: 'c:/users/p/appdata/local/programs/glide/glide.exe', localAppData: local }), 'installed');
  assert.equal(U.detectInstallKind({ markerExists: false, exePath: 'C:\\Users\\p\\Downloads\\Glide-win32-x64\\Glide.exe', localAppData: local }), 'portable');
  assert.equal(U.detectInstallKind({ markerExists: false, exePath: `${local}\\Programs\\GlideEvil\\Glide.exe`, localAppData: local }), 'portable');
  assert.equal(U.detectInstallKind({}), 'portable');
});

test('wiring: main IPC, launch check, preload, banner/settings, NSIS marker', () => {
  const main = src('main.js');
  assert.match(main, /handleMain\('glide:update-check'/);
  assert.match(main, /handleMain\('glide:update-install'/);
  assert.match(main, /handleMain\('glide:update-state'/);
  assert.match(main, /app\.isPackaged[\s\S]{0,300}checkForUpdates\(false\)/);
  assert.match(main, /UPDATE_LAUNCH_DELAY_MS/);
  assert.match(main, /isValidReleaseAssetUrl\(asset\.url, asset\.name\)/);
  assert.match(main, /updateDownload\.downloadInstallerAsset/);
  const dl = src('update-download.js');
  assert.match(dl, /isValidAssetRedirectUrl/);
  assert.match(dl, /onDisk !== asset\.size/);
  assert.match(dl, /Redirect was cancelled/);
  assert.match(main, /spawn\(installerPath, \['\/UPDATE'\]/);
  assert.match(main, /shell\.openExternal\(release\.releaseUrl\)/);
  const preload = src('preload.js');
  assert.match(preload, /updateCheck:/);
  assert.match(preload, /updateInstall:/);
  assert.match(preload, /onUpdateState:/);
  assert.doesNotMatch(src('preload-overlay.js'), /update/);
  const html = src('index.html');
  for (const id of ['updateBanner', 'updateNowBtn', 'updateLaterBtn',
    'updateCheckBtn', 'updateSettingsNowBtn', 'updateStatusNote']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /Check for updates/);
  const app = src('app.js');
  assert.match(app, /Update available — Glide v/);
  assert.match(app, /SmartScreen may warn — choose More info/);
  assert.match(app, /Downloading Glide v\$\{latest\} installer from GitHub… \$\{s\.progress/);
  const nsi = fs.readFileSync(path.join(__dirname, '..', 'installer', 'glide.nsi'), 'utf8');
  assert.match(nsi, /\.glide-installed/);
  assert.match(nsi, /"\/UPDATE"/);
  assert.match(nsi, /InstallDir "\$LOCALAPPDATA\\Programs\\Glide"/);
});

test('parseLinuxReleases: newest AppImage wins, drafts/foreign assets ignored', () => {
  const linuxAsset = (ver, extra) => Object.assign({
    name: `Glide-${ver}-linux-x64.AppImage`, size: 126_000_000, state: 'uploaded',
    browser_download_url:
      `https://github.com/CoderPiyush07/glide/releases/download/v${ver}/Glide-${ver}-linux-x64.AppImage`,
  }, extra || {});
  const list = [
    { tag_name: 'v0.21.1', draft: false, prerelease: false,
      html_url: 'https://github.com/CoderPiyush07/glide/releases/tag/v0.21.1',
      assets: [asset('Glide-Setup-0.21.1.exe')] },
    { tag_name: 'v0.22.0-beta.1', draft: false, prerelease: true,
      html_url: 'https://github.com/CoderPiyush07/glide/releases/tag/v0.22.0-beta.1',
      assets: [linuxAsset('0.22.0-beta.1')] },
    { tag_name: 'v0.23.0-beta.1', draft: true, prerelease: true,
      assets: [linuxAsset('0.23.0-beta.1')] },
    { tag_name: 'v0.24.0', draft: false, prerelease: false,
      assets: [linuxAsset('0.24.0', {
        browser_download_url: 'https://evil.example/Glide-0.24.0-linux-x64.AppImage' })] },
  ];
  const r = U.parseLinuxReleases(list, '0.22.0-beta.1');
  assert.equal(r.latestVersion, '0.22.0-beta.1');
  assert.equal(r.updateAvailable, false); // beta user on current beta: no nag
  assert.equal(r.prerelease, true);
  assert.equal(r.asset.name, 'Glide-0.22.0-beta.1-linux-x64.AppImage');
  assert.equal(U.parseLinuxReleases(list, '0.21.1').updateAvailable, true);
  // No Linux asset anywhere -> not eligible, never points at an .exe.
  const none = U.parseLinuxReleases([list[0]], '0.21.1');
  assert.equal(none.eligible, false);
  assert.equal(none.asset, null);
  assert.throws(() => U.parseLinuxReleases({ nope: true }, '0.21.1'),
    (e) => e.stage === 'check');
});

test('windows updater can never be offered the linux beta pre-release', () => {
  // /releases/latest excludes pre-releases; parseRelease also rejects
  // a prerelease payload outright, and only Glide-Setup-*.exe assets
  // are ever picked as installers.
  assert.match(U.UPDATE_API_URL, /\/releases\/latest$/);
  const beta = release({ tag_name: 'v0.22.0-beta.1', prerelease: true, assets: [{
    name: 'Glide-0.22.0-beta.1-linux-x64.AppImage', size: 126_000_000, state: 'uploaded',
    browser_download_url: 'https://github.com/CoderPiyush07/glide/releases/download/' +
      'v0.22.0-beta.1/Glide-0.22.0-beta.1-linux-x64.AppImage',
  }] });
  const r = U.parseRelease(beta, '0.21.1');
  assert.equal(r.eligible, false);
  assert.equal(r.updateAvailable, false);
  assert.equal(U.pickInstallerAsset(beta, '0.22.0-beta.1'), null);
  // Version ordering around the beta: stable 0.22.0 supersedes it.
  assert.equal(U.compareVersions('0.22.0', '0.22.0-beta.1'), 1);
  assert.equal(U.compareVersions('0.21.1', '0.22.0-beta.1'), -1);
});
