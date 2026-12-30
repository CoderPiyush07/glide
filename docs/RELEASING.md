# Releasing Glide

Checklist for publishing a new version (e.g. v0.16.1) to GitHub.

## Before tagging

- [ ] Bump `version` in `package.json` **and** `package-lock.json`
      (root package entry) so they agree; run `npm ci` from clean.
- [ ] `npm test` passes; interaction harness passes.
- [ ] README version + installer filename match the release.
- [ ] `THIRD_PARTY_NOTICES.md` still accurate (new deps, vendored
      bundles, fonts, models).
- [ ] No secrets or personal paths in tracked files: search for
      signed URLs (`fbcdn`, `oh=00_`), absolute home paths and tokens.
      `logo-options/` and `screenshot*.png` are gitignored — keep it
      that way; their generation metadata contains signed URLs.
- [ ] Decide on `src/vendor/` (~28 MB ONNX Runtime WASM): tracked as
      plain files for now. Git LFS is the upgrade path if clone size
      hurts; never gitignore it (captions would break on clone).
- [ ] Pin `ziglang` if `native/glide-capture.exe` was rebuilt
      (currently unpinned — see `native/build.sh`).

## Build

```sh
npm run package:win   # dist/Glide-win32-x64
npm run dist:win      # release/Glide-Setup-<version>.exe (+ SHA-256)
```

- [ ] Zip the portable build as `Glide-Windows.zip`
      (contains `Glide-win32-x64/Glide.exe`).
- [ ] Record SHA-256 for both the installer and the zip.
- [ ] Smoke-test on a real Windows PC: install (SmartScreen →
      More info → Run anyway), record, edit, captions, export,
      `.glide` double-click, uninstall keeps projects/models.

## Publish

- [ ] Tag `v<version>`, create the GitHub Release, attach
      `Glide-Setup-<version>.exe` and `Glide-Windows.zip`.
- [ ] Release notes: what changed, the unsigned/SmartScreen note,
      and the SHA-256 checksums.
- [ ] Enable private vulnerability reporting (Settings → Security)
      so the README security section works.
- [ ] Website/download links point at the new release.
