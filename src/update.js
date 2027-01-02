// Glide auto-update core logic (pure, no Electron): version compare,
// GitHub release parsing, installer-asset picking, URL validation and
// installed-vs-portable detection. main.js owns the network/download/
// spawn side and treats everything from the network as untrusted —
// a release is only ever acted on if it points at exactly
// github.com/CoderPiyush07/glide and a Glide-Setup-<version>.exe asset.
'use strict';

const UPDATE_REPO = 'CoderPiyush07/glide';
const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
// Linux beta check-only flow lists releases (pre-releases included)
// and looks for an AppImage asset. The Windows installer flow above
// only ever uses /releases/latest, which excludes pre-releases, and
// parseRelease rejects prerelease payloads — a Linux beta pre-release
// can never trigger a Windows user's updater.
const UPDATE_LIST_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=20`;
const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;
// Marker file the NSIS installer writes beside Glide.exe (installer/glide.nsi).
// The portable zip never contains it, so its absence means portable.
const INSTALL_MARKER = '.glide-installed';
// Sanity cap for a Glide installer (real builds are a few hundred MB).
const MAX_INSTALLER_BYTES = 2 * 1024 * 1024 * 1024;
// GitHub serves release-asset downloads via a redirect from github.com
// to one of these exact hosts (signed URL). Nothing else may serve the
// installer bytes.
const ASSET_REDIRECT_HOSTS = ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'];

function updateError(stage, message) {
  const e = new Error(message);
  e.stage = stage; // 'check' | 'download' | 'install'
  return e;
}

// "v0.16.3" / "0.16.3" / "1.0.0-beta.2" -> { parts:[n,n,n], pre:[...]|null }
// or null when it is not a plain dotted version. Build metadata (+...)
// is ignored for comparison, per semver.
function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
    .exec(value.trim());
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (parts.some((n) => !Number.isSafeInteger(n))) return null;
  let pre = null;
  if (m[4] !== undefined) {
    pre = m[4].split('.');
    if (pre.some((id) => id === '')) return null;
  }
  return { parts, pre, text: `${parts.join('.')}${pre ? '-' + pre.join('.') : ''}` };
}

// -1 / 0 / 1, or null when either side is unparseable. A prerelease
// sorts below the same release (1.0.0-beta < 1.0.0).
function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return null;
  for (let i = 0; i < 3; i++) {
    if (va.parts[i] !== vb.parts[i]) return va.parts[i] < vb.parts[i] ? -1 : 1;
  }
  if (!va.pre && !vb.pre) return 0;
  if (!va.pre) return 1;
  if (!vb.pre) return -1;
  const len = Math.max(va.pre.length, vb.pre.length);
  for (let i = 0; i < len; i++) {
    if (va.pre[i] === undefined) return -1;
    if (vb.pre[i] === undefined) return 1;
    const na = /^\d+$/.test(va.pre[i]) ? Number(va.pre[i]) : null;
    const nb = /^\d+$/.test(vb.pre[i]) ? Number(vb.pre[i]) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na < nb ? -1 : 1;
    } else if (na !== null) return -1; // numeric < alphanumeric (semver)
    else if (nb !== null) return 1;
    else if (va.pre[i] !== vb.pre[i]) return va.pre[i] < vb.pre[i] ? -1 : 1;
  }
  return 0;
}

function isUpdateAvailable(currentVersion, latestVersion) {
  const cmp = compareVersions(latestVersion, currentVersion);
  return cmp !== null && cmp > 0;
}

// Strict URL gate: https, exact host github.com, no credentials/port,
// no query/fragment, exact repo path. Returns the URL or null.
function strictGithubUrl(value, pathPattern) {
  if (typeof value !== 'string' || !value || value.length > 2048) return null;
  let u;
  try { u = new URL(value); } catch (_) { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' ||
      u.username || u.password || u.port || u.search || u.hash) return null;
  let pathname;
  try { pathname = decodeURIComponent(u.pathname); } catch (_) { return null; }
  if (pathname !== u.pathname) return null; // no %-encoded path tricks
  return pathPattern.test(pathname) ? u : null;
}

const ASSET_NAME_RE = /^Glide-Setup-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.exe$/;

// Only https://github.com/CoderPiyush07/glide/releases/download/<tag>/
// Glide-Setup-<version>.exe — optionally pinned to one exact asset name.
function isValidReleaseAssetUrl(value, expectedName) {
  const u = strictGithubUrl(value,
    /^\/CoderPiyush07\/glide\/releases\/download\/[^/]+\/Glide-Setup-[^/]+\.exe$/);
  if (!u) return false;
  const name = u.pathname.split('/').pop();
  if (!ASSET_NAME_RE.test(name)) return false;
  if (expectedName !== undefined && name !== expectedName) return false;
  return true;
}

// Only the release page for this repo (…/releases/tag/<tag> or …/releases).
function isValidReleasePageUrl(value) {
  return !!strictGithubUrl(value,
    /^\/CoderPiyush07\/glide\/releases(?:\/tag\/[^/]+)?$/);
}

// A redirect hop while downloading the installer: either another valid
// asset URL on github.com, or GitHub's signed asset CDN hosts.
function isValidAssetRedirectUrl(value) {
  if (isValidReleaseAssetUrl(value)) return true;
  if (typeof value !== 'string' || !value || value.length > 8192) return false;
  let u;
  try { u = new URL(value); } catch (_) { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
    ASSET_REDIRECT_HOSTS.includes(u.hostname);
}

// Pick the installer asset from a release's asset list. Prefers the
// asset whose embedded version matches the release version; otherwise
// a single unambiguous Glide-Setup-*.exe. Every candidate must carry a
// valid asset URL and a plausible uploaded size.
function pickInstallerAsset(release, versionText) {
  const assets = release && Array.isArray(release.assets) ? release.assets : [];
  const candidates = [];
  for (const a of assets) {
    if (!a || typeof a !== 'object') continue;
    const name = typeof a.name === 'string' ? a.name : '';
    const m = ASSET_NAME_RE.exec(name);
    if (!m || !parseVersion(m[1])) continue;
    if (a.state !== undefined && a.state !== 'uploaded') continue;
    const size = Number(a.size);
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_INSTALLER_BYTES) continue;
    if (!isValidReleaseAssetUrl(a.browser_download_url, name)) continue;
    candidates.push({ name, size, url: a.browser_download_url, version: m[1] });
  }
  if (!candidates.length) return null;
  const exact = candidates.filter((c) => compareVersions(c.version, versionText) === 0);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null; // ambiguous: never guess an installer
  return candidates.length === 1 ? candidates[0] : null;
}

// Parse a GitHub "latest release" API payload against the running
// version. Throws updateError('check', …) on anything malformed —
// the caller surfaces that exact stage in Settings.
function parseRelease(payload, currentVersion) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw updateError('check', 'GitHub returned an unexpected response (not a release).');
  }
  if (payload.draft || payload.prerelease) {
    // /releases/latest never returns these; if it somehow does, it is
    // not a stable update to offer.
    return { eligible: false, updateAvailable: false, latestVersion: null,
      releaseUrl: UPDATE_RELEASES_URL, asset: null };
  }
  const tag = typeof payload.tag_name === 'string' ? payload.tag_name.trim() : '';
  const latest = parseVersion(tag);
  if (!latest) {
    throw updateError('check',
      `GitHub's latest Glide release has an unrecognised version tag (${tag.slice(0, 40) || 'missing'}).`);
  }
  if (!parseVersion(currentVersion)) {
    throw updateError('check', `Glide's own version (${String(currentVersion).slice(0, 40)}) is unrecognised.`);
  }
  // Release page: trust only a validated URL for this repo/tag; fall
  // back to the releases index (constructed here, never from payload).
  const releaseUrl = isValidReleasePageUrl(payload.html_url)
    ? payload.html_url
    : `${UPDATE_RELEASES_URL}/tag/${encodeURIComponent(tag)}`;
  const asset = pickInstallerAsset(payload, latest.text);
  return {
    eligible: true,
    updateAvailable: isUpdateAvailable(currentVersion, latest.text),
    currentVersion: parseVersion(currentVersion).text,
    latestVersion: latest.text,
    tag,
    releaseUrl,
    asset, // may be null: portable can still open the page; installed errors at check stage
    publishedAt: typeof payload.published_at === 'string' ? payload.published_at : null,
  };
}

const LINUX_ASSET_NAME_RE = /^Glide-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)-linux-x64\.AppImage$/;

// Only https://github.com/CoderPiyush07/glide/releases/download/<tag>/
// Glide-<version>-linux-x64.AppImage — optionally pinned to one name.
function isValidLinuxAssetUrl(value, expectedName) {
  const u = strictGithubUrl(value,
    /^\/CoderPiyush07\/glide\/releases\/download\/[^/]+\/Glide-[^/]+-linux-x64\.AppImage$/);
  if (!u) return false;
  const name = u.pathname.split('/').pop();
  if (!LINUX_ASSET_NAME_RE.test(name)) return false;
  if (expectedName !== undefined && name !== expectedName) return false;
  return true;
}

// Parse a GitHub releases-list payload for the Linux check-only flow:
// newest non-draft release carrying a valid AppImage asset whose
// embedded version matches its tag. Pre-releases count (the Linux
// beta ships as one); drafts never do. Returns the same shape as
// parseRelease so main/renderer share the state rendering.
function parseLinuxReleases(payload, currentVersion) {
  if (!Array.isArray(payload)) {
    throw updateError('check', 'GitHub returned an unexpected response (not a release list).');
  }
  if (!parseVersion(currentVersion)) {
    throw updateError('check', `Glide's own version (${String(currentVersion).slice(0, 40)}) is unrecognised.`);
  }
  let best = null;
  for (const rel of payload) {
    if (!rel || typeof rel !== 'object' || rel.draft) continue;
    const tag = typeof rel.tag_name === 'string' ? rel.tag_name.trim() : '';
    const ver = parseVersion(tag);
    if (!ver) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    for (const a of assets) {
      if (!a || typeof a !== 'object') continue;
      const name = typeof a.name === 'string' ? a.name : '';
      const m = LINUX_ASSET_NAME_RE.exec(name);
      if (!m || compareVersions(m[1], ver.text) !== 0) continue;
      if (a.state !== undefined && a.state !== 'uploaded') continue;
      const size = Number(a.size);
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_INSTALLER_BYTES) continue;
      if (!isValidLinuxAssetUrl(a.browser_download_url, name)) continue;
      if (!best || compareVersions(ver.text, best.latestVersion) > 0) {
        best = {
          eligible: true,
          updateAvailable: isUpdateAvailable(currentVersion, ver.text),
          currentVersion: parseVersion(currentVersion).text,
          latestVersion: ver.text,
          tag,
          prerelease: !!rel.prerelease,
          releaseUrl: isValidReleasePageUrl(rel.html_url)
            ? rel.html_url
            : `${UPDATE_RELEASES_URL}/tag/${encodeURIComponent(tag)}`,
          asset: { name, size, url: a.browser_download_url, version: m[1] },
          publishedAt: typeof rel.published_at === 'string' ? rel.published_at : null,
        };
      }
    }
  }
  if (!best) {
    return { eligible: false, updateAvailable: false, latestVersion: null,
      releaseUrl: UPDATE_RELEASES_URL, asset: null };
  }
  return best;
}

// Installed vs portable. Installed = the NSIS marker sits beside the
// exe (covers a custom install folder) OR the exe lives under
// %LOCALAPPDATA%\Programs\Glide (covers installs from before the
// marker existed). Anything else (portable zip anywhere) is portable.
function detectInstallKind(opts) {
  const o = opts || {};
  if (o.markerExists) return 'installed';
  const exePath = typeof o.exePath === 'string' ? o.exePath : '';
  const localAppData = typeof o.localAppData === 'string' ? o.localAppData : '';
  if (exePath && localAppData) {
    const norm = (p) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    const exe = norm(exePath);
    const installDir = norm(localAppData) + '\\programs\\glide';
    if (exe === installDir + '\\glide.exe' || exe.startsWith(installDir + '\\')) {
      return 'installed';
    }
  }
  return 'portable';
}

module.exports = {
  UPDATE_REPO, UPDATE_API_URL, UPDATE_LIST_API_URL, UPDATE_RELEASES_URL, INSTALL_MARKER,
  MAX_INSTALLER_BYTES, ASSET_REDIRECT_HOSTS,
  updateError, parseVersion, compareVersions, isUpdateAvailable,
  isValidReleaseAssetUrl, isValidReleasePageUrl, isValidAssetRedirectUrl,
  pickInstallerAsset, parseRelease, detectInstallKind,
  isValidLinuxAssetUrl, parseLinuxReleases,
};
