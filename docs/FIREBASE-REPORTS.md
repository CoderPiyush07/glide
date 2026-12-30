# Glide bug reports — Firebase setup

Glide has an in-app **Report a bug** form (header bug icon, Help, and
Settings → Support). It collects a title, description, steps to
reproduce, an optional contact, and system info (Glide version, Windows
version, GPU, RAM) that is shown in the form and can be edited or
cleared before sending. Nothing is sent unless the user presses
**Send report** — there is no other telemetry.

Reports go from Glide's main process over HTTPS to the Firestore REST
API, collection **`glide_reports`**, create-only. Until the two config
values below are filled in, the form says the backend is not configured,
disables Send, and offers **Copy report text** instead. It never fakes a
successful send.

## One-time setup (about 10 minutes)

1. **Create a Firebase project** at
   [console.firebase.google.com](https://console.firebase.google.com)
   (free Spark plan is enough). Google Analytics is not needed — turn it
   off during creation.
2. **Create the Firestore database**: Build → Firestore Database →
   Create database → **Production mode** → pick a region close to you.
   Production mode starts deny-all, which is what we want; the rules in
   step 3 open exactly one create-only path.
3. **Publish the rules** from [`firestore.rules`](../firestore.rules) at
   the repo root. Either:
   - Console: Firestore Database → Rules → paste the whole file →
     Publish, or
   - CLI: `npm i -g firebase-tools`, `firebase login`,
     `firebase use <project-id>`, then from the repo root
     `firebase deploy --only firestore:rules`
     ([`firebase.json`](../firebase.json) already points at the rules).
4. **Get the two config values**: Project settings (gear icon) →
   General:
   - **Project ID** (e.g. `glide-app-12345`)
   - **Web API Key** (starts with `AIza…`). If none is shown, add a Web
     app (</> icon) — you don't need to deploy anything; registering the
     app just creates the key.
5. **Fill in [`src/report-config.js`](../src/report-config.js)**:

   ```js
   module.exports = {
     firebase: {
       projectId: 'glide-app-12345',
       apiKey: 'AIza…',
       databaseId: '(default)',
     },
   };
   ```

   The Web API key is a project identifier, not a secret — it ships in
   every Firebase web app, and access is controlled by the rules, not
   the key. Never put a service-account key or any admin credential in
   this file. Leave `databaseId` as `'(default)'` unless you created a
   named database.
6. **Rebuild Glide** the normal way and send yourself a test report from
   the form. It should appear in Firestore Database → Data →
   `glide_reports` as a new document, and the form should show
   "Report sent … reference: `<document id>`".

## Reading reports

Firebase console → Firestore Database → Data → `glide_reports`. Each
document has `title`, `description`, `steps`, optional `contact`,
optional `appVersion` / `windowsVersion` / `gpu` / `ram` (absent when
the user cleared them), plus `source: "glide-desktop"`,
`schemaVersion: 1`, and `createdAt`. Delete handled reports right there
in the console — the API itself cannot read, update, or delete them, by
design (rules deny it; only your Google login in the console can).

## What the rules allow, exactly

- `create` on `glide_reports/{id}` only, with an allowlisted field set,
  required title/description/steps, per-field size caps matching
  `LIMITS` in `src/report.js` (title 120, description/steps 4000,
  contact 200, system fields 40–200 chars), `source`/`schemaVersion`
  pinned, and a `createdAt` timestamp near the server time.
- No read/update/delete for anyone via the API; every other collection
  is denied outright.

## Abuse notes (read before shipping)

Create-only public writes can be spammed by anyone who extracts the
project ID + API key from the app and posts junk documents directly.
The caps keep each document small (max ~9 KB of text), and the free tier
allows 20k writes/day, so cost risk is minimal — the real cost is noise
in the collection. Mitigations if it ever becomes a problem, in order:
delete junk in the console; tighten the rules (e.g. shorter caps);
temporarily set `allow create: if false;` and republish (the form will
then show the exact Firestore rejection and users can copy the report
text instead); or move behind a small authenticated endpoint. App Check
does not cover plain desktop REST clients, so it is not used here.

To disable reports in a build entirely, empty `projectId`/`apiKey` in
`src/report-config.js` — the form falls back to copy-text mode.

## Troubleshooting

- **Form says "backend is not configured"** — `projectId`/`apiKey` in
  `src/report-config.js` are empty, placeholder, or malformed, or the
  build predates filling them in. The banner names which value.
- **HTTP 403 PERMISSION_DENIED** — rules not published, published to a
  different project/database, or the document failed validation (field
  over a cap, wrong `source`). Re-publish `firestore.rules` and check
  the project ID matches.
- **HTTP 400 INVALID_ARGUMENT** — usually a wrong `databaseId` or a
  malformed project ID. `'(default)'` is correct for a standard setup.
- **HTTP 404** — Firestore database not created yet in that project, or
  wrong project ID.
- **Timeout / could not reach Firestore** — the user's connection or a
  firewall; the form keeps their text and offers copy instead.
